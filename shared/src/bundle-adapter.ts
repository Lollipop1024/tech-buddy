// 跨端共享 L0 适配层（§9 解析管线）。单一源码：scripts / apps/admin-tool / cloudfunctions/admin 共用。
// 哈希用 cyrb53（./hash），不依赖 node: 专属 API，浏览器/Node 通用。
import { cyrb53 as sha256 } from './hash'
import { parseDocument, normalizeDocId } from './parser-core'
import {
  DIRECTIONS,
  DIRECTION_NAMES,
  resolveUnitDirection,
  buildDirectionCorrection,
  type DirectionCorrection
} from './direction'
import type { BundleManifest, CategoryKey } from './types'

const CATEGORY_KEYS: CategoryKey[] = ['frontend', 'backend', 'ai', 'scenario']

export function jobRoleToCategoryKey(jobRole: string): string {
  const r = String(jobRole || '')
  if (/前端/.test(r)) return 'frontend'
  if (/AI|Agent|智能体/.test(r)) return 'ai'
  if (/场景|scenario/i.test(r)) return 'scenario'
  return 'backend'
}

const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/
const FENCE_RE = /^\s*(`{3,}|~{3,})\s*(.*)$/
const TABLE_ROW_RE = /^\s*\|(.+)\|\s*$/

const IMAGE_RE = /^\s*!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"([^"]*)")?\s*\)\s*$/
const QUOTE_RE = /^\s*>\s?(.*)$/

/** 由图片外链扩展名推断 mime（无法探测时回退 png） */
function inferMimeFromUrl(url: string): string {
  const u = url.split('?')[0].split('#')[0].toLowerCase()
  if (u.endsWith('.png')) return 'image/png'
  if (u.endsWith('.jpg') || u.endsWith('.jpeg')) return 'image/jpeg'
  if (u.endsWith('.gif')) return 'image/gif'
  if (u.endsWith('.webp')) return 'image/webp'
  if (u.endsWith('.svg')) return 'image/svg+xml'
  return 'image/png'
}

/**
 * 把单题正文切分为富内容块（text/code/table/image），并收集图片媒体资产。
 *
 * 识别规则：
 * - 代码块：``` 或 ~~~ 围栏（见 FENCE_RE），逐字保留；
 * - 表格：| 行（见 TABLE_ROW_RE），分隔行推导对齐；
 * - 引用：连续 `>` 行合并为一个 quote 文本块（保留原文，渲染端按引用样式呈现）；
 * - 图片：独立 `![alt](url)` 行结构化为 ImageBlock，并登记 media 资产（sourceUrl 供云端按 assetId 存储）。
 *
 * 返回 { blocks, media }：blocks 交给 bank 单元，media 由 buildBundle 汇总到 bundle.media。
 */
export function splitContentBlocks(content: string, unitId: string) {
  const raw = String(content || '').replace(/\r\n?/g, '\n')
  const lines = raw.split('\n')
  const blocks: any[] = []
  const media: any[] = []
  const mediaSeen = new Set<string>()
  let order = 0
  let textBuf: string[] = []
  let codeBuf: any = null
  let tableBuf: any = null
  let quoteMode = false

  const flushText = () => {
    if (textBuf.length === 0) {
      quoteMode = false
      return
    }
    const seg = textBuf.join('\n').trim()
    textBuf = []
    const wasQuote = quoteMode
    quoteMode = false
    if (!seg) return
    blocks.push({
      blockId: `${unitId}-b${order}`, kind: 'text', order, raw: seg, hash: sha256(seg), text: seg, quote: wasQuote
    })
    order += 1
  }
  const flushCode = () => {
    if (!codeBuf) return
    const code = codeBuf.lines.join('\n')
    const all = '```' + (codeBuf.lang || '') + '\n' + code + '\n```'
    blocks.push({
      blockId: `${unitId}-b${order}`, kind: 'code', order, raw: all, hash: sha256(all),
      lang: codeBuf.lang || null, code, fence: '```', lineCount: code.split('\n').length
    })
    order += 1
    codeBuf = null
  }
  const splitRow = (r: string) =>
    r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((s) => s.trim())
  const flushTable = () => {
    if (!tableBuf) return
    const rawRows = tableBuf.rows
    tableBuf = null
    const dataRows = rawRows.filter((r: string) => !TABLE_SEP_RE.test(r))
    if (dataRows.length < 2) {
      textBuf.push(...rawRows)
      return
    }
    const header = splitRow(dataRows[0])
    const body = dataRows.slice(1).map(splitRow)
    const sepRow = rawRows.find((r: string) => TABLE_SEP_RE.test(r))
    let align: (string | null)[] = header.map(() => null)
    if (sepRow) {
      align = splitRow(sepRow).map((c) =>
        /:.*:/.test(c) ? 'center' : /^:/.test(c) ? 'left' : /:$/.test(c) ? 'right' : null
      )
    }
    const rows = [header, ...body]
    const all = rawRows.join('\n')
    blocks.push({
      blockId: `${unitId}-b${order}`, kind: 'table', order, raw: all, hash: sha256(all),
      rows, align, hasHeader: true
    })
    order += 1
  }

  for (const line of lines) {
    if (codeBuf) {
      if (FENCE_RE.test(line)) { flushCode(); continue }
      codeBuf.lines.push(line)
      continue
    }
    const fence = line.match(FENCE_RE)
    if (fence) {
      flushText(); flushTable()
      codeBuf = { lang: fence[2], lines: [] }
      continue
    }
    if (TABLE_ROW_RE.test(line)) {
      if (!tableBuf) tableBuf = { rows: [] }
      tableBuf.rows.push(line.trim())
      continue
    }
    // 引用块：连续 `>` 行合并为一个 quote 文本块
    const quote = line.match(QUOTE_RE)
    if (quote) {
      if (!quoteMode) { flushText(); flushTable(); quoteMode = true }
      textBuf.push(quote[1])
      continue
    }
    if (quoteMode) { flushText(); quoteMode = false }
    // 独立图片行：结构化为 ImageBlock，并登记媒体资产（云端按 assetId 存储真实二进制）
    const img = line.match(IMAGE_RE)
    if (img) {
      flushText(); flushTable()
      const alt = img[1]
      const url = img[2]
      const caption = img[3] || alt || undefined
      const assetId = 'm' + sha256(url).slice(0, 16)
      const all = `![${alt}](${url})`
      if (!mediaSeen.has(assetId)) {
        mediaSeen.add(assetId)
        media.push({ assetId, path: assetId, mime: inferMimeFromUrl(url), width: 1, height: 1, bytes: 0, sourceUrl: url })
      }
      blocks.push({
        blockId: `${unitId}-b${order}`, kind: 'image', order, raw: all, hash: sha256(all),
        assetId, alt, width: 1, height: 1, mime: inferMimeFromUrl(url), caption
      })
      order += 1
      continue
    }
    flushTable()
    textBuf.push(line)
  }
  flushText(); flushCode(); flushTable()

  if (blocks.length === 0) {
    blocks.push({ blockId: `${unitId}-b0`, kind: 'text', order: 0, raw, hash: sha256(raw), text: raw })
  }
  return { blocks, media }
}

export function buildPlaceholderQuiz(unit: any, answer: string) {
  const correctText = String(answer).split('\n')[0].trim() || unit.title
  return {
    id: unit.unitId,
    unitId: unit.unitId,
    topicId: unit.topicId,
    categoryKey: unit.categoryKey,
    kind: 'single',
    stem: unit.stem,
    options: [
      { key: 'A', text: correctText, origin: 'source', sourceRef: 'answer:0' },
      { key: 'B', text: '（干扰项待 AI 生成，见 Skill 形态 C）', origin: 'llm', sourceRef: null }
    ],
    answerKeys: ['A'],
    difficulty: unit.difficulty,
    tags: unit.tags,
    generation: {
      method: 'placeholder',
      model: 'builtin:placeholder',
      promptVersion: 'v1',
      seed: null,
      typeReason: '占位题：正确项直引原文答案首句，干扰项待 LLM 生成（Skill 形态 C 替换）',
      distractorStrategy: ['待生成'],
      confidence: 'low'
    }
  }
}

export function buildBundle(params: any): BundleManifest {
  const { docId, sourceFile, jobRole, markdown, questions, report, options = {} } = params
  // 文档声明方向：按方向拆分的文档应与此一致；不一致时逐题由章节/内容校正
  const declared = (options.declaredCategoryKey && DIRECTIONS.includes(options.declaredCategoryKey)
    ? options.declaredCategoryKey
    : jobRoleToCategoryKey(jobRole)) as CategoryKey
  const categoryByPart: Record<string, CategoryKey> = options.categoryByPart || {}
  const preserveScenario = options.generateScenarioQuiz !== true
  const topicMap = new Map()
  const bank: any[] = []
  const quiz: any[] = []
  const skipped: any[] = []
  const directionCorrections: DirectionCorrection[] = []
  // 图片媒体资产汇总（由各题 splitContentBlocks 产出，按 assetId 去重）
  const mediaAssets: any[] = []
  const mediaSeen = new Set<string>()
  const directionStats: Record<CategoryKey, number> = { frontend: 0, backend: 0, ai: 0, scenario: 0 }
  let mixedCount = 0
  let scenarioPreserved = 0
  let order = 0

  for (const q of questions) {
    order += 1
    const unitId = q.id
    const part = q.part || '未分类'
    const partOrder = q.partOrder || 1
    const content = q.content || ''
    const answer = q.answer || ''

    // 逐题方向归属：章节名明确信号 > 混合章节内容判定 > 文档声明兜底
    const assignment = resolveUnitDirection({
      part,
      section: q.section,
      title: q.title,
      content: `${content}\n${answer}`,
      tags: q.tags,
      declared,
      categoryByPart
    })
    const dir = assignment.categoryKey
    directionStats[dir] += 1
    if (assignment.mixed) mixedCount += 1
    const correction = buildDirectionCorrection(unitId, q.title || '', part, declared, assignment)
    if (correction) directionCorrections.push(correction)

    // 混合章节可能跨方向：topic 按 (章节, 方向) 拆分，保证分类树与 bankByCategoryKey 一致
    const topicKey = `${docId}::${part}::${dir}`
    if (!topicMap.has(topicKey)) {
      topicMap.set(topicKey, {
        id: topicKey,
        name: assignment.mixed ? `${part}（${DIRECTION_NAMES[dir]}）` : part,
        categoryKey: dir,
        partOrder,
        docId
      })
    }

    const { blocks, media } = splitContentBlocks(content, unitId)
    for (const m of media) {
      if (!mediaSeen.has(m.assetId)) {
        mediaSeen.add(m.assetId)
        mediaAssets.push(m)
      }
    }
    const unit = {
      unitId,
      docId,
      topicId: topicKey,
      categoryKey: dir,
      order,
      group: null,
      title: q.title || '',
      stem: q.title || '',
      answer,
      analysis: answer,
      difficulty: q.difficulty || 'medium',
      tags: q.tags || [],
      sourceHash: sha256(`${q.title}|${content}`),
      sourceRange: { startLine: order, endLine: order },
      blocks
    }
    bank.push(unit)

    if (preserveScenario && dir === 'scenario') {
      // 场景题是开放设计题，不由 LLM 改造成选择题：原文原样保留在保真题库 bank，
      // 不进入练习选择题集合（数据集 B），避免生成失真选项。
      skipped.push({ unitId, reason: 'scenario-preserved' })
      scenarioPreserved += 1
    } else if (answer.trim()) {
      quiz.push(buildPlaceholderQuiz(unit, answer))
    } else {
      skipped.push({ unitId, reason: 'no-answer' })
    }
  }

  // 方向判定明细挂到 report，供①解析页与③审核页展示/复核
  if (report && typeof report === 'object') {
    report.direction = {
      declared,
      stats: directionStats,
      mixedCount,
      scenarioPreserved,
      corrections: directionCorrections
    }
  }

  const topics = [...topicMap.values()]
  const categories = CATEGORY_KEYS.map((key, i) => ({
    key,
    name: { frontend: '前端', backend: '后端', ai: 'AI', scenario: '场景题' }[key],
    order: i + 1
  }))

  return {
    schemaVersion: '1.0.0',
    docId,
    sourceFile,
    sourceHash: sha256(markdown || docId),
    parserVersion: '1.0.0-adapter-web',
    generatedAt: new Date().toISOString(),
    mediaBase: 'media/',
    counts: {
      units: bank.length,
      quiz: quiz.length,
      skipped: skipped.length,
      dropped: 0,
      media: mediaAssets.length,
      topics: topics.length
    },
    categories,
    topics,
    media: mediaAssets,
    bank,
    quiz,
    skipped
  }
}

export function markdownToBundle(markdown: string, options: any = {}) {
  const fileName = options.fileName || 'unknown.md'
  const docId = options.docId || normalizeDocId(fileName)
  // 透传解析选项（含非题目内容过滤开关 / 自定义章节关键词），此前只传 fileName/docId 导致配置无法生效
  const { questions, report } = parseDocument(markdown, { ...options, fileName, docId })
  const jobRole = options.jobRole || questions[0]?.jobRole || '通用'
  const bundle = buildBundle({ docId, sourceFile: fileName, jobRole, markdown, questions, report, options })
  return { bundle, report, questions }
}
