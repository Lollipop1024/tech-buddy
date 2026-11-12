'use strict'
/**
 * parser-core.cjs —— 解析核心「单一源码」（本地 CLI 与云函数共用，§4.11.3）
 *
 * 零第三方依赖：自建轻量块级 AST（代码块隔离 → 块树 → 策略分类 → 多 detector 提取
 * → 规范化 → 富化 → 校验）。接口保持 parseDocument / extractQuestions 稳定；
 * 后续升级 remark AST 时只需替换 tokenize 层（§4.9），下游不变。
 *
 * 设计原则：detect, don't assume —— 差异在解析期吸收，不修改源文档结构。
 */
const crypto = require('node:crypto')

const MAX_BYTES = 2 * 1024 * 1024 // 单文档上限，超出拒绝并告警
const MAX_KNOWLEDGE_BLOCKS = 20
const CODE_TOKEN = (i) => `\u0000CODEBLOCK_${i}\u0000`
const CODE_TOKEN_RE = /\u0000CODEBLOCK_(\d+)\u0000/g

// —— 配置化模式（§4.8）：调规则不改主干 ——
const PATTERNS = {
  heading: /^(#{1,6})\s+(.+?)\s*#*\s*$/,
  qPrefix: /^(?:Q(\d+)|(\d+)|([一二三四五六七八九十百]+))\s*[\.、:：]\s*(.+)$/,
  boldQ: /^\*\*\s*(?:Q)?(\d+)\s*[:：]\s*(.+?)\s*\*\*\s*$/,
  answer: /^(?:[-*+]\s+)?(?:\*\*)?(?:参考答|参考答案|参考要点|标准答案|答案|答)(?:\*\*)?\s*[:：]\s*(.+)$/,
  listItem: /^\s*(?:[-*+]|\d+\.)\s+(.+)$/,
  blockquote: /^\s*>\s?(.+)$/,
  tableRow: /^\s*\|(.+)\|\s*$/,
  tableSep: /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/,
  hr: /^\s*(?:-{3,}|\*{3,}|_{3,}|={10,})\s*$/,
  fence: /^\s*(`{3,}|~{3,})\s*(.*)$/,
  closeFence: /^\s*(`{3,}|~{3,})\s*$/,
  frontmatterKey: /^\s*([A-Za-z_][\w-]*)\s*[:：]\s*(.+?)\s*$/,
  indexHeading: /(速查索引|必考重点|高频考点|进阶考点|场景设计题|主题索引矩阵|统一目录|目录)/,
  partHeading: /^(?:#\s*)?(第\s*[0-9一二三四五六七八九十百]+\s*(?:部分|章)|[一二三四五六七八九十]+、)/,
  followUpHeading: /^#{1,6}\s*.*🔥.*(?:高频追问|追问)/,
  trapHeading: /^#{1,6}\s*.*(?:⚠️|易错陷阱)/,
  splitHeading: /^#{1,6}\s*[AB]\s*[\.、]\s*(?:技术深度拆解|面试口述|拆解|口述)/,
  qHeading: /^#{1,6}\s+Q\d+\s*[\.、:：]/,
  chapterHeading: /^#{1,6}\s*第\s*\d+\s*章/,
  numberedQ: /^#{1,6}\s*\d+\s*[\.、]\s*.+/
}

const EMOJI_TAGS = [
  [/🔥/, '必考'], [/⭐/, '高频'], [/💡/, '进阶'], [/🚀/, '实战'],
  [/🎯/, '场景'], [/🌐/, '分布式'], [/🤖/, 'Agent'], [/📚/, '基础'], [/⚠️/, '易错']
]

function sha1(value) {
  return crypto.createHash('sha1').update(value).digest('hex')
}

/** 由文件名推导 docId（去 A- 前缀与扩展名） */
function normalizeDocId(fileName) {
  return String(fileName || 'unknown')
    .replace(/\.md$/i, '')
    .replace(/^A-/, '')
    .toLowerCase()
    .replace(/[^\w\u4e00-\u9fa5-]/g, '-')
}

/** 幂等 id：hash(docId + 章节路径 + 序)，重跑不重复（§4.4 / §4.11.3） */
function buildId(docId, path, order) {
  return sha1(`${docId}|${path}|${order}`).slice(0, 16)
}

/** 岗位推断：frontmatter 优先，其次文件名（§3.2 缺字段给默认值） */
function inferJobRole(fileName, frontmatter) {
  if (frontmatter.jobRole || frontmatter.job_role) {
    return frontmatter.jobRole || frontmatter.job_role
  }
  const name = String(fileName || '')
  if (/Java/i.test(name)) return 'Java全栈'
  if (/简历|拆解|口述/.test(name)) return 'Java全栈'
  if (/智能体|Agent/i.test(name)) return 'AI智能体'
  if (/AI/i.test(name)) return '全栈AI应用'
  if (/前端/.test(name)) return '前端'
  if (/索引|速查/.test(name)) return 'Java全栈'
  return '通用'
}

function inferTags(text, tags) {
  const out = new Set(tags)
  for (const [re, tag] of EMOJI_TAGS) if (re.test(text)) out.add(tag)
  return [...out]
}

function inferDifficulty(text) {
  if (/🔥|💡|源码|底层|原理|调优|深挖|设计|实现|优化|进阶/.test(text)) return 'hard'
  if (/🌱|是什么|概念|简介|定义|基础|入门/.test(text)) return 'easy'
  return 'medium'
}

// —— ① 预处理：BOM / 换行 / frontmatter / 代码围栏隔离 ——
function preprocess(markdown) {
  if (typeof markdown !== 'string') throw new TypeError('markdown must be a string')
  const warnings = []
  let text = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')

  const frontmatter = {}
  if (/^---\s*\n/.test(text)) {
    const end = text.indexOf('\n---', 4)
    if (end > -1) {
      for (const line of text.slice(4, end).split('\n')) {
        const m = line.match(PATTERNS.frontmatterKey)
        if (m) frontmatter[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
      }
      text = text.slice(end + 4)
    } else {
      warnings.push('frontmatter 未闭合，已按正文处理')
    }
  }

  const codeBlocks = []
  const lines = []
  let inFence = false
  let fenceChar = ''
  let buf = []
  for (const line of text.split('\n')) {
    if (!inFence) {
      const fence = line.match(PATTERNS.fence)
      if (fence) {
        inFence = true
        fenceChar = fence[1][0]
        buf = [line]
        continue
      }
      lines.push(line)
      continue
    }
    buf.push(line)
    const close = line.match(PATTERNS.closeFence)
    if (close && close[1][0] === fenceChar) {
      const idx = codeBlocks.length
      codeBlocks.push(buf.join('\n'))
      lines.push(CODE_TOKEN(idx))
      inFence = false
      buf = []
    }
  }
  if (inFence) {
    // 未闭合围栏整体作为代码块占位，避免其中的 # 被误判为标题
    warnings.push('代码围栏未闭合，已原样保留')
    const idx = codeBlocks.length
    codeBlocks.push(buf.join('\n'))
    lines.push(CODE_TOKEN(idx))
    buf = []
  }

  // 渲染归一化待办（§4.9）：仅标注，不改写正文
  for (const block of codeBlocks) {
    if (/^\s*(`{3,}|~{3,})\s*mermaid/i.test(block)) warnings.push('含 Mermaid 块，渲染归一化待处理')
  }
  if (/\$\$/.test(text)) warnings.push('含数学公式 $$，渲染归一化待处理')
  if (/\[\^\d+\]/.test(text)) warnings.push('含脚注引用，渲染归一化待处理')
  if (/:::|>\s*\[!\w+\]/.test(text)) warnings.push('含 directive / GitHub Alert，渲染归一化待处理')

  return { lines, codeBlocks, frontmatter, warnings }
}

function restoreCode(text, codeBlocks) {
  return String(text).replace(CODE_TOKEN_RE, (_, i) => codeBlocks[Number(i)] ?? '')
}

// —— ② 策略注册表：分类只做家族级富化，不改提取逻辑（§4.9）——
const STRATEGIES = [
  {
    family: 'C1 宝典式',
    supports: (c) => c.followUp > 0 || c.trap > 0 || c.chapter > 2,
    enrich: () => ({ tags: ['追问', '宝典'] })
  },
  {
    family: 'C2 问答式',
    supports: (c) => c.qHeading >= 1,
    enrich: () => ({ tags: ['问答'] })
  },
  {
    family: 'C3 拆解式',
    supports: (c) => c.split > 0 || (c.mixedSub > 2 && c.numbered < 3),
    enrich: () => ({ tags: ['拆解', '口述'] })
  },
  {
    family: 'A 编号题库',
    supports: (c) => c.numbered > 3 && c.index >= 3,
    enrich: () => ({ tags: ['编号题库'] })
  },
  {
    family: 'B 索引抽取版',
    supports: (c) => c.numbered > 3,
    enrich: () => ({ tags: ['索引抽取'] })
  },
  { family: 'generic', supports: () => true, enrich: () => ({ tags: [] }) }
]

function classify(lines) {
  const c = { followUp: 0, trap: 0, chapter: 0, qHeading: 0, split: 0, mixedSub: 0, numbered: 0, index: 0 }
  for (const line of lines) {
    if (PATTERNS.followUpHeading.test(line)) c.followUp++
    if (PATTERNS.trapHeading.test(line)) c.trap++
    if (PATTERNS.chapterHeading.test(line)) c.chapter++
    if (PATTERNS.qHeading.test(line)) c.qHeading++
    if (PATTERNS.splitHeading.test(line)) c.split++
    if (PATTERNS.numberedQ.test(line)) c.numbered++
    if (PATTERNS.indexHeading.test(line)) c.index++
    if (/^####\s*(?:\d+\.|.*[一二三四五六七八九十]+、)/.test(line)) c.mixedSub++
  }
  const strategy = STRATEGIES.find((s) => s.supports(c)) || STRATEGIES[STRATEGIES.length - 1]
  return { family: strategy.family, enrich: strategy.enrich(), features: c }
}

// —— ③ 题目 detector：任一命中即视为题单元（§4.7）——
function matchHeading(line) {
  const m = line.match(PATTERNS.heading)
  return m ? { level: m[1].length, text: m[2].trim() } : null
}

/** 返回 { order, title, kind } 或 null；level>=4 且非 Q 编号视为小节，不产题 */
function detectQuestionLine(line, context) {
  const heading = matchHeading(line)
  if (heading) {
    const p = heading.text.match(PATTERNS.qPrefix)
    if (p) {
      const isQ = Boolean(p[1])
      const numeric = p[2]
      const chinese = p[3]
      const title = p[4].trim()
      // 小数编号（1.1 小节）不算题
      if (!isQ && numeric && /^\d+\.\d/.test(heading.text)) return null
      // 四级及以下非 Q 编号视为小节（C3 的 #### 1. 整体架构）
      if (!isQ && heading.level >= 4) return null
      // 中文编号多用于「部分/专题」，仅问句才算题
      if (!isQ && chinese && !/[？?]\s*$/.test(title)) return null
      return { order: Number(p[1] || p[2] || 0) || null, title, kind: 'heading', level: heading.level }
    }
    return null
  }
  if (PATTERNS.tableSep.test(line)) return null

  const bold = line.match(PATTERNS.boldQ)
  if (bold) return { order: Number(bold[1]), title: bold[2].trim(), kind: 'boldQ', level: 3 }

  // 列表项题：须带 Q 编号 / 问号结尾，或处于 ⚠️ 易错陷阱块内
  const list = line.match(PATTERNS.listItem)
  if (list) {
    const raw = list[1].trim()
    const q = raw.match(/^(?:Q)?(\d+)\s*[:：.、]\s*(.+)$/)
    const text = q ? q[2] : raw
    if (context.trapMode || /[？?]\s*$/.test(text) || q) {
      return { order: q ? Number(q[1]) : null, title: text, kind: 'list', level: 4 }
    }
  }

  // 引用内题
  const quote = line.match(PATTERNS.blockquote)
  if (quote) {
    const raw = quote[1].trim()
    if (/[？?]\s*$/.test(raw)) {
      return { order: null, title: raw.replace(/^(?:Q)?\d+\s*[:：.、]\s*/, ''), kind: 'quote', level: 4 }
    }
  }

  // 表格行题：仅在「问题/答案」对照表内生效
  const table = line.match(PATTERNS.tableRow)
  if (table && context.tableQA && !PATTERNS.tableSep.test(line)) {
    const cells = table[1].split('|').map((s) => s.trim())
    if (cells.length >= 2 && cells[0] && cells[0] !== context.tableQA.header[0]) {
      const qIndex = context.tableQA.qIndex
      const aIndex = context.tableQA.aIndex
      const title = cells[qIndex] || cells[0]
      if (title && !/^-+$/.test(title)) {
        return { order: null, title, kind: 'table', level: 4, answer: cells[aIndex] || '' }
      }
    }
  }

  return null
}

function detectTableQA(line) {
  const m = line.match(PATTERNS.tableRow)
  if (!m) return null
  const cells = m[1].split('|').map((s) => s.trim())
  const qIndex = cells.findIndex((c) => /问题|题目|Q$|考点/.test(c))
  const aIndex = cells.findIndex((c) => /答案|答|参考要点|解析/.test(c))
  if (qIndex > -1 && aIndex > -1 && qIndex !== aIndex) {
    return { header: cells, qIndex, aIndex }
  }
  return null
}

// —— ④ 规范化：映射到统一 QuestionItem Schema（§4.5 / §4.12.4）——
function buildItem(raw, ctx) {
  const { docId, sourceFile, jobRole, familyTags, frontmatter } = ctx
  // 题目归属其创建时的章节快照；仅 knowledge 降级块用 ctx 兜底
  const part = raw.part !== undefined ? raw.part : ctx.part
  const partOrder = raw.partOrder !== undefined ? raw.partOrder : ctx.partOrder
  const section = raw.section !== undefined ? raw.section : ctx.section || ''
  const text = `${raw.title}\n${raw.content}`
  const tags = inferTags(text, [
    ...familyTags,
    ...(frontmatter.tags ? String(frontmatter.tags).split(/[,，\s]+/).filter(Boolean) : [])
  ])
  return {
    id: buildId(docId, `${part}/${section || ''}`, raw.order),
    docId,
    sourceFile,
    jobRole: frontmatter.jobRole || jobRole,
    part,
    partOrder,
    section: section || undefined,
    type: raw.type,
    kind: 'essay',
    title: raw.title,
    content: raw.content,
    answer: raw.answer || undefined,
    options: undefined,
    answerKeys: undefined,
    tags,
    difficulty: inferDifficulty(text),
    status: 'draft',
    order: raw.order
  }
}

/**
 * 主入口：Markdown → { questions, report }
 * 任何异常都收敛进 report，不抛出（§3.2 单文件失败不中断批处理）。
 */
function parseDocument(markdown, options = {}) {
  const fileName = options.fileName || 'unknown.md'
  const docId = options.docId || normalizeDocId(fileName)
  const sourceFile = fileName
  const warnings = []
  const emptyReport = (extra = {}) => ({
    sourceFile, docId, family: 'generic', questionCount: 0, qaCount: 0,
    trapCount: 0, knowledgeCount: 0, warnings, skipped: true, ...extra
  })

  try {
    if (typeof markdown !== 'string' || !markdown.trim()) {
      warnings.push('输入为空或非字符串')
      return { questions: [], report: emptyReport() }
    }
    if (Buffer.byteLength(markdown, 'utf8') > MAX_BYTES) {
      warnings.push(`文档超过 ${MAX_BYTES} 字节上限，已拒绝解析`)
      return { questions: [], report: emptyReport() }
    }

    const { lines, codeBlocks, frontmatter, warnings: preWarnings } = preprocess(markdown)
    warnings.push(...preWarnings)
    const { family, enrich, features } = classify(lines)
    const jobRole = inferJobRole(fileName, frontmatter)

    // 相对层级追踪：part 取最近的高层标题，section 取最近的次级标题
    let part = '未分类'
    let partOrder = 0
    let section = ''
    let trapMode = false
    let followUpMode = false
    let tableQA = null
    let order = 0
    const units = []

    let current = null
    const closeCurrent = () => {
      if (!current) return
      current.raw.content = restoreCode(current.raw.contentLines.join('\n').trim(), codeBlocks)
      delete current.raw.contentLines
      units.push(current.raw)
      current = null
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const heading = matchHeading(line)

      // 表格 Q&A 表头探测
      const header = detectTableQA(line)
      if (header) { tableQA = header; continue }
      if (tableQA && !PATTERNS.tableRow.test(line)) tableQA = null

      const context = { tableQA, trapMode }
      const detected = detectQuestionLine(line, context)

      if (heading && !detected) {
        const isIndex = PATTERNS.indexHeading.test(heading.text) && heading.level >= 2
        const isPart = heading.level <= 2 && (PATTERNS.partHeading.test(heading.text) || /第\s*\d+\s*部分/.test(heading.text))
        const isChapter = PATTERNS.chapterHeading.test(line)
        const isFollowUp = PATTERNS.followUpHeading.test(line)
        const isTrap = PATTERNS.trapHeading.test(line)
        const isSplit = PATTERNS.splitHeading.test(line)

        // 任何非题标题（同级或更高级）都结束当前题单元
        if (current && heading.level <= current.level) closeCurrent()

        if (isIndex) {
          trapMode = false; followUpMode = false
        } else if (isPart || isChapter) {
          part = heading.text.replace(/^#+\s*/, '')
          partOrder += 1
          section = ''
          trapMode = false; followUpMode = false
        } else if (isFollowUp || isTrap) {
          section = heading.text
          followUpMode = isFollowUp
          trapMode = isTrap
        } else if (isSplit) {
          section = heading.text
        } else if (heading.level >= 3) {
          section = heading.text
        } else if (heading.level === 1) {
          part = heading.text
          partOrder += 1
          section = ''
        }
        continue
      }

      if (PATTERNS.hr.test(line)) { closeCurrent(); trapMode = false; followUpMode = false; continue }

      if (detected && detected.kind !== 'table' && current && detected.level <= current.level) closeCurrent()

      if (detected) {
        if (current && detected.kind === 'table') closeCurrent()
        order += 1
        const type = trapMode ? 'trap' : 'qa'
        current = {
          level: detected.level,
          raw: {
            order,
            type,
            title: detected.title,
            answer: detected.answer || '',
            content: '',
            contentLines: [],
            // 章节快照：题目归属其所在章节，而非文档末尾章节
            part,
            partOrder,
            section
          }
        }
        continue
      }

      if (current) {
        current.raw.contentLines.push(line)
        const answerMatch = line.match(PATTERNS.answer)
        if (answerMatch && !current.raw.answer) {
          current.raw.answer = restoreCode(answerMatch[1].trim(), codeBlocks)
        }
      }
    }
    closeCurrent()

    // 规范化 + 内容哈希去重（§4.4）
    const seen = new Set()
    let duplicates = 0
    const questions = []
    for (const raw of units) {
      const fingerprint = sha1(`${raw.title}|${raw.content}`)
      if (seen.has(fingerprint)) { duplicates++; continue }
      seen.add(fingerprint)
      questions.push(buildItem(raw, {
        docId, sourceFile, jobRole, part: raw.part || part,
        partOrder: raw.partOrder || partOrder, section: raw.section || section,
        familyTags: enrich.tags, frontmatter
      }))
    }

    // 无法归类内容 → 按章节降级为 knowledge 块，绝不丢弃（§3.2）
    if (questions.length === 0 && lines.some((l) => l.trim() && !PATTERNS.hr.test(l))) {
      const segments = []
      let seg = { part: frontmatter.title || '未分类', section: '', lines: [] }
      for (const line of lines) {
        const h = matchHeading(line)
        if (h && h.level <= 2 && !PATTERNS.indexHeading.test(h.text)) {
          if (seg.lines.some((l) => l.trim())) segments.push(seg)
          seg = { part: h.text, section: '', lines: [] }
          continue
        }
        if (h && h.level === 3) seg.section = h.text
        seg.lines.push(line)
      }
      if (seg.lines.some((l) => l.trim())) segments.push(seg)

      for (const s of segments.slice(0, MAX_KNOWLEDGE_BLOCKS)) {
        const content = restoreCode(s.lines.join('\n'), codeBlocks).trim()
        if (!content) continue
        order += 1
        questions.push(buildItem({
          order, type: 'knowledge',
          title: `${s.part}${s.section ? ` · ${s.section}` : ''}`,
          content, answer: ''
        }, {
          docId, sourceFile, jobRole, part: s.part, partOrder: 1,
          section: s.section, familyTags: enrich.tags, frontmatter
        }))
      }
      if (segments.length > MAX_KNOWLEDGE_BLOCKS) {
        warnings.push(`knowledge 块超过 ${MAX_KNOWLEDGE_BLOCKS} 段，已截断`)
      }
      warnings.push('未识别到题目单元，已按章节降级为 knowledge 块')
    }

    if (duplicates > 0) warnings.push(`合并重复题 ${duplicates} 条`)
    if (questions.length === 0) warnings.push('解析结果为空')

    const qaCount = questions.filter((q) => q.type === 'qa').length
    const trapCount = questions.filter((q) => q.type === 'trap').length
    const knowledgeCount = questions.filter((q) => q.type === 'knowledge').length
    const report = {
      sourceFile, docId, family, questionCount: questions.length, qaCount, trapCount,
      knowledgeCount, warnings, skipped: questions.length === 0, features
    }
    return { questions, report }
  } catch (error) {
    warnings.push(`解析异常：${error && error.message ? error.message : String(error)}`)
    return { questions: [], report: emptyReport({ error: warnings[warnings.length - 1] }) }
  }
}

/** 兼容旧调用：只取题目数组 */
function extractQuestions(markdown, options = {}) {
  return parseDocument(markdown, options).questions
}

/**
 * 幂等 upsert 计划（纯函数，便于离线测试）：
 * - 命中既有 id → update（被覆盖项回到 draft 供复核）
 * - 新 id → add
 * - 既有但本次未出现 → keep（保留原状，§4.12.3-6）
 */
function planUpsert(newQuestions, existingQuestions = []) {
  const byId = new Map((existingQuestions || []).map((q) => [q.id, q]))
  const toAdd = []
  const toUpdate = []
  for (const q of newQuestions || []) {
    const old = byId.get(q.id)
    if (old) {
      toUpdate.push({ _id: old._id, data: { ...q, status: 'draft' } })
      byId.delete(q.id)
    } else {
      toAdd.push({ ...q, status: 'draft' })
    }
  }
  const toKeep = [...byId.values()].map((q) => q.id)
  return { toAdd, toUpdate, toKeep }
}

// —— 前后端共享契约（§4.11.6）：云函数写入前校验，前端 TS 类型由测试做构建期比对 ——
const QUESTION_SCHEMA = {
  required: [
    'id', 'docId', 'sourceFile', 'jobRole', 'part', 'partOrder',
    'type', 'kind', 'title', 'content', 'tags', 'status', 'order'
  ],
  enums: {
    type: ['qa', 'trap', 'knowledge', 'index'],
    kind: ['essay', 'single', 'multiple', 'judge'],
    status: ['draft', 'published', 'archived'],
    difficulty: ['easy', 'medium', 'hard']
  },
  arrayFields: ['tags', 'options', 'answerKeys']
}

function validateQuestionItem(item) {
  const errors = []
  if (!item || typeof item !== 'object') {
    return { valid: false, errors: ['not an object'] }
  }
  for (const field of QUESTION_SCHEMA.required) {
    if (item[field] === undefined || item[field] === null) errors.push(`missing ${field}`)
  }
  for (const [field, values] of Object.entries(QUESTION_SCHEMA.enums)) {
    if (item[field] !== undefined && !values.includes(item[field])) {
      errors.push(`invalid ${field}: ${item[field]}`)
    }
  }
  for (const field of QUESTION_SCHEMA.arrayFields) {
    if (item[field] !== undefined && !Array.isArray(item[field])) {
      errors.push(`${field} must be array`)
    }
  }
  if (typeof item.title === 'string' && !item.title.trim()) errors.push('empty title')
  return { valid: errors.length === 0, errors }
}

module.exports = {
  MAX_BYTES, PATTERNS, QUESTION_SCHEMA,
  normalizeDocId, buildId, inferJobRole, preprocess, classify,
  detectQuestionLine, parseDocument, extractQuestions, planUpsert,
  validateQuestionItem
}
