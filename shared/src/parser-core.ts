// 跨端共享解析核心（单一源码 / single source of truth）。
// 被 scripts/（Node）、apps/admin-tool（浏览器 / Vite）、cloudfunctions/admin（经 sync）共同引用。
// 设计原则：detect, don't assume。哈希用 cyrb53（../hash），不依赖 node: 专属 API，浏览器/Node 通用。
import { cyrb53 } from './hash'
import { DIRECTIONS, DIRECTION_NAMES } from './direction'

export const MAX_BYTES = 2 * 1024 * 1024
export const MAX_KNOWLEDGE_BLOCKS = 20
const CODE_TOKEN = (i: number) => `\u0000CODEBLOCK_${i}\u0000`
const CODE_TOKEN_RE = /\u0000CODEBLOCK_(\d+)\u0000/g

export const PATTERNS = {
  heading: /^(#{1,6})\s+(.+?)\s*#*\s*$/,
  qPrefix: /^(?:Q(\d+)|(\d+)|([一二三四五六七八九十百]+))\s*[\.、:：]\s*(.+)$/,
  boldQ: /^\*\*\s*(?:Q)?(\d+)\s*[:：]\s*(.+?)\s*\*\*\s*$/,
  answer:
    /^(?:[-*+]\s+)?(?:\*\*)?(?:参考答|参考答案|参考要点|标准答案|答案|答)(?:\*\*)?\s*[:：]\s*(.+)$/,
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

const EMOJI_TAGS: [RegExp, string][] = [
  [/🔥/, '必考'], [/⭐/, '高频'], [/💡/, '进阶'], [/🚀/, '实战'],
  [/🎯/, '场景'], [/🌐/, '分布式'], [/🤖/, 'Agent'], [/📚/, '基础'], [/⚠️/, '易错']
]

function sha1(value: string): string {
  return cyrb53(value)
}

/**
 * 由源文件名推导文档 docId（ASCII 安全标识符）。
 *
 * 设计要点（与云端 replaceBundle 闸门协作，见 cloudfunctions/admin/db-helpers.cjs 的 DOC_ID_RE）：
 * 1. 去扩展名、去历史 `A-` 前缀、转小写，得到可读 slug；
 * 2. 用方向的「类型编码」（CategoryKey，纯 ASCII：frontend/backend/ai/scenario）替换中文方向名
 *    （前端/后端/AI/场景题），使 docId 天然编码方向，且导出文件名（bundle-<docId>.json）与类型编码一一对应；
 * 3. 其余非 ASCII / 非法字符折叠为 `-`，确保 docId 全程 ASCII、长度 ≤ 64。
 *
 * 说明：新导出约定「优先」使用 ASCII 类型编码（标识符 / URL 更安全、跨系统一致）；
 * 但云端闸门仍兼容历史中文 docId（如 `1-前端`），以满足新旧数据集方案的衔接与端到端跑通。
 *
 * 示例：`1.前端.md` → `1-frontend`；`A-Java全栈工程师面试题.md` → `java`。
 *
 * @param fileName - 源 Markdown 文件名（含或不合扩展名）
 * @returns ASCII docId，作为云端幂等键与导出文件名核心段
 */
export function normalizeDocId(fileName: string): string {
  let docId = String(fileName || 'unknown')
    .replace(/\.md$/i, '')
    .replace(/^A-/, '')
    .toLowerCase()
  // 步骤 2：中文方向名 → 类型编码（保证方向被编码且为 ASCII）
  for (const key of DIRECTIONS) {
    const name = DIRECTION_NAMES[key]
    if (name && docId.includes(name)) docId = docId.split(name).join(key)
  }
  // 步骤 3：清理剩余非 ASCII / 非法字符，折叠连字符并截断
  docId = docId
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
  return docId.slice(0, 64)
}

export function buildId(docId: string, path: string, order: number): string {
  return sha1(`${docId}|${path}|${order}`).slice(0, 16)
}

export function inferJobRole(fileName: string, frontmatter: Record<string, unknown>): string {
  if (frontmatter.jobRole || frontmatter.job_role) {
    return String(frontmatter.jobRole || frontmatter.job_role)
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

function inferTags(text: string, tags: string[]): string[] {
  const out = new Set(tags)
  for (const [re, tag] of EMOJI_TAGS) if (re.test(text)) out.add(tag)
  return [...out]
}

function inferDifficulty(text: string): 'easy' | 'medium' | 'hard' {
  if (/🔥|💡|源码|底层|原理|调优|深挖|设计|实现|优化|进阶/.test(text)) return 'hard'
  if (/🌱|是什么|概念|简介|定义|基础|入门/.test(text)) return 'easy'
  return 'medium'
}

function byteLength(s: string): number {
  return new TextEncoder().encode(s).length
}

// ——— 非面试题内容过滤 ———
// 源题库文档常混入与「可作答面试题」无关的内容：
//  1) 求职材料章节：自我介绍 / 自我优势介绍 / 简历 / 面试流程等；
//  2) 答案正文里的小标题：AT模式（…）、案例一：…、…最佳实践、… vs …对比；
//  3) 示例代码里被引用块误抽的提示词：「请思考下一步应该做什么？」+ 正文全是引用代码。
// 这些进入数据集 A 会污染题库，且②生成时会变成无意义的练习题。
// 设计原则：保守优先 —— 带问号 / 有真实答案 / trap / knowledge 一律保留，宁可漏过滤也不误删真题。

/** 默认「非技术题章节」关键词（命中 part / section 即整节过滤），可通过 options 追加或整体关闭 */
export const DEFAULT_NON_QUIZ_SECTION_KEYWORDS = [
  // 求职材料 / 自我介绍
  '自我优势介绍', '自我介绍', '个人简介', '个人优势', '简历', '求职材料',
  '面试流程', '面试礼仪', '着装', '薪资谈判', '入职准备', '备考计划', '版权声明',
  // HR / 行为面 / 反问面试官（明确不含技术题的章节）
  'HR面', 'HR 面', '人力资源面', '行为面', '行为面试', '反问面试官', '软技能',
  '离职原因', '职业规划', '薪资福利', '薪酬待遇', 'offer谈判', '入职流程'
]

// 非技术面试题：HR / 行为面 / 反问面试官 / 求职话术。
// 这类题常带问号甚至带参考答案，故需在「带问号即保留」之前判定。
// 采用明确词表而非泛化语义，避免误伤「如何设计秒杀系统」等真正的技术场景题。
const NON_TECHNICAL_QUESTION_PATTERNS: RegExp[] = [
  /离职|跳槽|上一家|上家公司|为什么离开|为何离开|离开.*公司/,
  /职业规划|职业目标|个人规划|未来.*规划|[三五]年.*规划/,
  /期望薪资|薪资期望|薪酬|工资|待遇|加班|出差|到岗|入职时间|offer|年终奖|五险一金/i,
  /自我介绍|介绍.*自己|说说你|谈谈你|你的优点|你的缺点|优缺点|自我评价|个人优势/,
  /团队规模|团队分工|培养机制|技术栈是什么|公司.*发展方向|公司.*文化|公司.*前景|团队.*挑战/,
  /为什么选择我们|为什么来我们|为何应聘|为什么应聘|为什么加入/,
  /有什么想问|想了解.*我们|想问我们|反问面试官/,
  /工作中.*最难|最有成就感|与.*同事|和.*领导|同事.*冲突|沟通.*矛盾/,
  /你.*(?:能接受|如何看待|怎么看待).*(?:加班|出差|薪资|考核|管理)/
]

// 答案内小标题形态：仅在「无问号 + 无真实答案」时才参与判定
const NON_QUIZ_TITLE_PATTERNS: RegExp[] = [
  /^(?:具体案例|典型案例|案例[一二三四五六七八九十百\d]+|示例\d*)\s*[:：]/,
  /[（(][^）)]*[）)]\s*$/, // 末尾括号补充说明，如「AT模式（Automatic Transaction，推荐）」
  /(?:最佳实践|通用思路总结|思路总结|经验总结|要点总结|对比总结)$/,
  /\bvs\b.{0,12}(?:对比|比较)$/i
]

// 示例代码中的元指令提示词（不是考察候选人的题目）
const META_PROMPT_TITLE_RE = /^(?:请思考|请分析|请给出|请继续|请判断|下一步应该|思考下一步)/

function hasRealAnswer(answer: unknown): boolean {
  const s = String(answer ?? '').trim()
  if (!s || s.length < 2) return false
  // 「**」「---」等纯符号占位符不算答案（与 quiz-gen 的判定保持一致）
  return !/^[*_#\-~·、,，。.\s]+$/.test(s)
}

// 正文是否几乎全是「> 引用的代码」：用于识别从示例代码字符串里误抽的伪题目
function looksLikeQuotedCode(content: unknown): boolean {
  const lines = String(content ?? '').split('\n').filter((l) => l.trim())
  if (lines.length < 3) return false
  const quoted = lines.filter((l) => /^\s*>/.test(l)).length
  const codeLike = lines.filter((l) => /[;{}()]|\b(?:public|private|class|return|import|void|String)\b/.test(l)).length
  return quoted / lines.length > 0.5 && codeLike / lines.length > 0.3
}

/**
 * 判断一条解析单元是否属于「非面试题内容」。
 * @returns 过滤原因；null 表示应保留
 */
export function classifyNonQuizUnit(
  unit: { title?: string; answer?: string; content?: string; type?: string; part?: string; section?: string },
  sectionKeywords: string[] = DEFAULT_NON_QUIZ_SECTION_KEYWORDS,
  filterNonTechnical = true
): string | null {
  const title = String(unit.title ?? '').trim()
  if (!title) return null

  // trap（易错陷阱）与 knowledge（降级块）是合法内容，一律豁免，先于章节判定
  if (unit.type === 'trap' || unit.type === 'knowledge') return null

  // 1) 章节级：整节都是求职材料 / HR 面，与「技术场景题」无关（不受答案/问号影响）
  const sectionText = `${unit.part ?? ''} ${unit.section ?? ''}`
  const hit = sectionKeywords.find((k) => k && sectionText.includes(k))
  if (hit) return `非技术题章节（含「${hit}」）`

  // 后续规则仅针对 qa 单元
  if (unit.type !== 'qa') return null

  // 2) HR / 行为面 / 反问类题目：即使带问号、有参考答案也要过滤
  if (filterNonTechnical && NON_TECHNICAL_QUESTION_PATTERNS.some((re) => re.test(title))) {
    return 'HR / 行为面 / 反问类问题（非技术题）'
  }

  // 2) 有真实答案的单元一律保留（如「Q1. 请说明 HashMap 的底层结构」这类无问号真题）
  if (hasRealAnswer(unit.answer)) return null

  // 3) 带问号的是真题目；仅「问号形态 + 元指令词 + 正文全是引用代码」才是伪题
  if (/[？?]/.test(title)) {
    if (META_PROMPT_TITLE_RE.test(title) && looksLikeQuotedCode(unit.content)) {
      return '示例代码中的提示词（非题目）'
    }
    return null
  }

  // 4) 无问号 + 无答案 + 小标题形态 → 答案正文的子标题
  if (NON_QUIZ_TITLE_PATTERNS.some((re) => re.test(title))) return '答案内小标题（非题目）'

  return null
}

export function preprocess(markdown: string) {
  if (typeof markdown !== 'string') throw new TypeError('markdown must be a string')
  const warnings: string[] = []
  let text = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')

  const frontmatter: Record<string, string> = {}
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

  const codeBlocks: string[] = []
  const lines: string[] = []
  let inFence = false
  let fenceChar = ''
  let buf: string[] = []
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
    warnings.push('代码围栏未闭合，已原样保留')
    const idx = codeBlocks.length
    codeBlocks.push(buf.join('\n'))
    lines.push(CODE_TOKEN(idx))
    buf = []
  }

  for (const block of codeBlocks) {
    if (/^\s*(`{3,}|~{3,})\s*mermaid/i.test(block)) warnings.push('含 Mermaid 块，渲染归一化待处理')
  }
  if (/\$\$/.test(text)) warnings.push('含数学公式 $$，渲染归一化待处理')
  if (/\[\^\d+\]/.test(text)) warnings.push('含脚注引用，渲染归一化待处理')
  if (/:::|>\s*\[!\w+\]/.test(text)) warnings.push('含 directive / GitHub Alert，渲染归一化待处理')

  return { lines, codeBlocks, frontmatter, warnings }
}

function restoreCode(text: string, codeBlocks: string[]): string {
  return String(text).replace(CODE_TOKEN_RE, (_, i) => codeBlocks[Number(i)] ?? '')
}

const STRATEGIES = [
  { family: 'C1 宝典式', supports: (c: any) => c.followUp > 0 || c.trap > 0 || c.chapter > 2, enrich: () => ({ tags: ['追问', '宝典'] }) },
  { family: 'C2 问答式', supports: (c: any) => c.qHeading >= 1, enrich: () => ({ tags: ['问答'] }) },
  { family: 'C3 拆解式', supports: (c: any) => c.split > 0 || (c.mixedSub > 2 && c.numbered < 3), enrich: () => ({ tags: ['拆解', '口述'] }) },
  { family: 'A 编号题库', supports: (c: any) => c.numbered > 3 && c.index >= 3, enrich: () => ({ tags: ['编号题库'] }) },
  { family: 'B 索引抽取版', supports: (c: any) => c.numbered > 3, enrich: () => ({ tags: ['索引抽取'] }) },
  { family: 'generic', supports: () => true, enrich: () => ({ tags: [] }) }
]

export function classify(lines: string[]) {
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

function matchHeading(line: string) {
  const m = line.match(PATTERNS.heading)
  return m ? { level: m[1].length, text: m[2].trim() } : null
}

export function detectQuestionLine(line: string, context: any) {
  const heading = matchHeading(line)
  if (heading) {
    const p = heading.text.match(PATTERNS.qPrefix)
    if (p) {
      const isQ = Boolean(p[1])
      const numeric = p[2]
      const chinese = p[3]
      const title = p[4].trim()
      if (!isQ && numeric && /^\d+\.\d/.test(heading.text)) return null
      if (!isQ && heading.level >= 4) return null
      if (!isQ && chinese && !/[？?]\s*$/.test(title)) return null
      return { order: Number(p[1] || p[2] || 0) || null, title, kind: 'heading', level: heading.level }
    }
    return null
  }
  if (PATTERNS.tableSep.test(line)) return null

  const bold = line.match(PATTERNS.boldQ)
  if (bold) return { order: Number(bold[1]), title: bold[2].trim(), kind: 'boldQ', level: 3 }

  const list = line.match(PATTERNS.listItem)
  if (list) {
    const raw = list[1].trim()
    const q = raw.match(/^(?:Q)?(\d+)\s*[:：.、]\s*(.+)$/)
    const text = q ? q[2] : raw
    if (context.trapMode || /[？?]\s*$/.test(text) || q) {
      return { order: q ? Number(q[1]) : null, title: text, kind: 'list', level: 4 }
    }
  }

  const quote = line.match(PATTERNS.blockquote)
  if (quote) {
    const raw = quote[1].trim()
    if (/[？?]\s*$/.test(raw)) {
      return { order: null, title: raw.replace(/^(?:Q)?\d+\s*[:：.、]\s*/, ''), kind: 'quote', level: 4 }
    }
  }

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

function detectTableQA(line: string) {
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

function buildItem(raw: any, ctx: any) {
  const { docId, sourceFile, jobRole, familyTags, frontmatter } = ctx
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

export function parseDocument(markdown: string, options: any = {}) {
  const fileName = options.fileName || 'unknown.md'
  const docId = options.docId || normalizeDocId(fileName)
  const sourceFile = fileName
  const warnings: string[] = []
  const emptyReport = (extra: any = {}) => ({
    sourceFile, docId, family: 'generic', questionCount: 0, qaCount: 0,
    trapCount: 0, knowledgeCount: 0, warnings, skipped: true,
    filteredNonQuiz: [] as { title: string; reason: string }[], ...extra
  })

  try {
    if (typeof markdown !== 'string' || !markdown.trim()) {
      warnings.push('输入为空或非字符串')
      return { questions: [], report: emptyReport() }
    }
    if (byteLength(markdown) > MAX_BYTES) {
      warnings.push(`文档超过 ${MAX_BYTES} 字节上限，已拒绝解析`)
      return { questions: [], report: emptyReport() }
    }

    const { lines, codeBlocks, frontmatter, warnings: preWarnings } = preprocess(markdown)
    warnings.push(...preWarnings)
    const { family, enrich, features } = classify(lines)
    const jobRole = inferJobRole(fileName, frontmatter)

    let part = '未分类'
    let partOrder = 0
    let section = ''
    let trapMode = false
    let followUpMode = false
    let tableQA: any = null
    let order = 0
    const units: any[] = []

    let current: any = null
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

      const header = detectTableQA(line)
      if (header) { tableQA = header; continue }
      if (tableQA && !PATTERNS.tableRow.test(line)) tableQA = null

      const context = { tableQA, trapMode }
      const detected = detectQuestionLine(line, context)

      if (heading && !detected) {
        // 「第 N 部分 / 第 N 章」是正文章节，即使标题里含「高频考点」也不能当索引跳过，
        // 否则该章节不会设置 part，其下题目会被并入上一个 part 而丢失方向归属。
        const isPart = heading.level <= 2 && (PATTERNS.partHeading.test(heading.text) || /第\s*[0-9一二三四五六七八九十百]+\s*部分/.test(heading.text))
        const isIndex = !isPart && PATTERNS.indexHeading.test(heading.text) && heading.level >= 2
        const isChapter = PATTERNS.chapterHeading.test(line)
        const isFollowUp = PATTERNS.followUpHeading.test(line)
        const isTrap = PATTERNS.trapHeading.test(line)
        const isSplit = PATTERNS.splitHeading.test(line)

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

      // 识别到新题目即结束上一题：此前用「level <= current.level」判断，
      // 会让 heading 题（level 3）之后紧跟的 list / quote 题（level 4）直接覆盖 current，
      // 导致前一道真题被吞掉。层级只影响标题归属，不应决定是否收束当前单元。
      if (detected && current) closeCurrent()

      if (detected) {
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

    const seen = new Set<string>()
    let duplicates = 0
    const questions: any[] = []
    // 非题目内容过滤：默认开启；options.keepNonQuizContent=true 可整体关闭，
    // options.extraNonQuizSectionKeywords 可追加自定义章节关键词。
    const filterEnabled = options.keepNonQuizContent !== true
    // 仅保留技术场景题：默认开启 HR / 行为面过滤；keepNonTechnicalContent=true 可单独保留这类题
    const filterNonTechnical = options.keepNonTechnicalContent !== true
    const sectionKeywords = [
      ...DEFAULT_NON_QUIZ_SECTION_KEYWORDS,
      ...(Array.isArray(options.extraNonQuizSectionKeywords) ? options.extraNonQuizSectionKeywords : [])
    ]
    const filteredNonQuiz: { title: string; reason: string }[] = []
    for (const raw of units) {
      const fingerprint = sha1(`${raw.title}|${raw.content}`)
      if (seen.has(fingerprint)) { duplicates++; continue }
      seen.add(fingerprint)
      const item = buildItem(raw, {
        docId, sourceFile, jobRole, part: raw.part || part,
        partOrder: raw.partOrder || partOrder, section: raw.section || section,
        familyTags: enrich.tags, frontmatter
      })
      if (filterEnabled) {
        const reason = classifyNonQuizUnit(item, sectionKeywords, filterNonTechnical)
        if (reason) { filteredNonQuiz.push({ title: item.title, reason }); continue }
      }
      questions.push(item)
    }

    // 过滤后为空不应再降级为 knowledge 块（否则被过滤的内容会绕一圈回到题库）
    if (questions.length === 0 && filteredNonQuiz.length === 0 && lines.some((l) => l.trim() && !PATTERNS.hr.test(l))) {
      const segments: any[] = []
      let seg = { part: (frontmatter as any).title || '未分类', section: '', lines: [] as string[] }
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
    if (filteredNonQuiz.length > 0) {
      warnings.push(`已过滤 ${filteredNonQuiz.length} 条非面试题内容（自我介绍 / 答案内小标题 / 代码提示词等）`)
    }
    if (questions.length === 0) warnings.push('解析结果为空')

    const qaCount = questions.filter((q) => q.type === 'qa').length
    const trapCount = questions.filter((q) => q.type === 'trap').length
    const knowledgeCount = questions.filter((q) => q.type === 'knowledge').length
    const report = {
      sourceFile, docId, family, questionCount: questions.length, qaCount, trapCount,
      knowledgeCount, warnings, skipped: questions.length === 0, features,
      filteredNonQuiz
    }
    return { questions, report }
  } catch (error: any) {
    warnings.push(`解析异常：${error && error.message ? error.message : String(error)}`)
    return { questions: [], report: emptyReport({ error: warnings[warnings.length - 1] }) }
  }
}

export function extractQuestions(markdown: string, options: any = {}) {
  return parseDocument(markdown, options).questions
}

export function planUpsert(newQuestions: any[] = [], existingQuestions: any[] = []) {
  const byId = new Map((existingQuestions || []).map((q) => [q.id, q]))
  const toAdd: any[] = []
  const toUpdate: any[] = []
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

export const QUESTION_SCHEMA = {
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

export function validateQuestionItem(item: any) {
  const errors: string[] = []
  if (!item || typeof item !== 'object') return { valid: false, errors: ['not an object'] }
  for (const field of QUESTION_SCHEMA.required) {
    if (item[field] === undefined || item[field] === null) errors.push(`missing ${field}`)
  }
  for (const [field, values] of Object.entries(QUESTION_SCHEMA.enums)) {
    if (item[field] !== undefined && !(values as string[]).includes(item[field])) {
      errors.push(`invalid ${field}: ${item[field]}`)
    }
  }
  for (const field of QUESTION_SCHEMA.arrayFields) {
    if (item[field] !== undefined && !Array.isArray(item[field])) errors.push(`${field} must be array`)
  }
  if (typeof item.title === 'string' && !item.title.trim()) errors.push('empty title')
  return { valid: errors.length === 0, errors }
}
