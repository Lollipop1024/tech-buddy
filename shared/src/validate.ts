// 跨端共享 L2 校验闸门：移植自 tech-buddy/src/services/repository/bundle.ts 的 validateBundle，
// 对齐 docs/data-model.md §9 契约。纯函数、浏览器/Node 通用，返回 { valid, errors }。
import type { BundleManifest } from './types'

const CATEGORY_KEYS = ['frontend', 'backend', 'ai', 'scenario']
const TOPIC_FIELDS = ['id', 'name', 'categoryKey', 'partOrder', 'docId']
const BLOCK_KINDS = ['text', 'code', 'table', 'image', 'chart', 'math', 'footnote', 'unknown']
const QUIZ_KINDS = ['single', 'multiple', 'judge', 'essay']
const DIFFICULTIES = ['easy', 'medium', 'hard']

function isNonEmpty(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0
}
function isPositiveInt(v: unknown): boolean {
  return typeof v === 'number' && Number.isInteger(v) && v > 0
}
function isNonNegativeInt(v: unknown): boolean {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0
}
function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : []
}

export interface ValidationResult {
  valid: boolean
  errors: string[]
}

export function validateBundle(raw: unknown): ValidationResult {
  const errors: string[] = []
  const b = raw as Partial<BundleManifest>
  if (!b || typeof b !== 'object') {
    return { valid: false, errors: ['bundle 不是对象'] }
  }

  // —— 分类 ——
  const categories = asArray<any>(b.categories)
  if (categories.length !== 4) errors.push(`categories length must be 4, got ${categories.length}`)
  const categoryKeys = new Set<string>()
  for (const c of categories) {
    if (!isNonEmpty(c?.key) || !CATEGORY_KEYS.includes(c.key)) errors.push(`invalid category key: ${String(c?.key)}`)
    else if (categoryKeys.has(c.key)) errors.push(`duplicate category key: ${c.key}`)
    else categoryKeys.add(c.key)
  }

  // —— 主题 ——
  const topicIds = new Set<string>()
  for (const t of asArray<any>(b.topics)) {
    if (!isNonEmpty(t?.id)) { errors.push('topic missing id'); continue }
    if (topicIds.has(t.id)) errors.push(`duplicate topic id: ${t.id}`)
    topicIds.add(t.id)
    if (!t?.categoryKey || !categoryKeys.has(t.categoryKey)) errors.push(`topic ${t.id} unresolved categoryKey`)
    if (!isPositiveInt(t?.partOrder)) errors.push(`topic ${t.id} invalid partOrder`)
    if (t?.docId !== b.docId) errors.push(`topic ${t.id} docId mismatch`)
  }

  // —— A 数据集：保真题库 ——
  const unitIds = new Set<string>()
  const blockIds = new Set<string>()
  for (const u of asArray<any>(b.bank)) {
    if (!isNonEmpty(u?.unitId)) { errors.push('bank unit missing unitId'); continue }
    if (unitIds.has(u.unitId)) errors.push(`duplicate unitId: ${u.unitId}`)
    unitIds.add(u.unitId)
    if (!isNonEmpty(u?.topicId) || !topicIds.has(u.topicId)) errors.push(`unit ${u.unitId} unresolved topicId`)
    if (!u?.categoryKey || !categoryKeys.has(u.categoryKey)) errors.push(`unit ${u.unitId} unresolved categoryKey`)
    if (!isPositiveInt(u?.order)) errors.push(`unit ${u.unitId} invalid order`)
    if (!isNonEmpty(u?.title)) errors.push(`unit ${u.unitId} empty title`)
    if (typeof u?.answer !== 'string' || typeof u?.analysis !== 'string') {
      errors.push(`unit ${u.unitId} answer/analysis must be string`)
    }
    const range = u?.sourceRange
    if (!range || !isPositiveInt(range.startLine) || !isPositiveInt(range.endLine) || range.endLine < range.startLine) {
      errors.push(`unit ${u.unitId} invalid sourceRange`)
    }
    if (!Array.isArray(u?.blocks)) { errors.push(`unit ${u.unitId} blocks must be array`); continue }
    let prevOrder = -1
    for (const blk of u.blocks) {
      if (!isNonEmpty(blk?.blockId)) { errors.push(`unit ${u.unitId} block missing blockId`); continue }
      if (blockIds.has(blk.blockId)) errors.push(`duplicate blockId: ${blk.blockId}`)
      blockIds.add(blk.blockId)
      if (!blk?.kind || !BLOCK_KINDS.includes(blk.kind)) errors.push(`block ${blk.blockId} invalid kind`)
      if (!isNonNegativeInt(blk?.order) || (blk.order as number) <= prevOrder) {
        errors.push(`block ${blk.blockId} order must strictly increase`)
      }
      prevOrder = typeof blk.order === 'number' ? blk.order : prevOrder
      if (typeof blk?.raw !== 'string' || !isNonEmpty(blk?.hash)) errors.push(`block ${blk.blockId} raw/hash invalid`)
      if (blk.kind === 'code') {
        if (typeof blk.code !== 'string' || !String(blk.code).trim()) errors.push(`block ${blk.blockId} code missing`)
      }
      if (blk.kind === 'table') {
        const rows = blk.rows
        if (!Array.isArray(rows) || rows.length < 2) errors.push(`block ${blk.blockId} table needs >=2 rows`)
        else if (!rows.every((r: unknown) => Array.isArray(r))) errors.push(`block ${blk.blockId} table rows must be 2D`)
      }
      if (blk.kind === 'image' || blk.kind === 'chart') {
        const ref = blk.assetId
        if (!isNonEmpty(ref)) errors.push(`block ${blk.blockId} unresolved assetId`)
        if (!isPositiveInt(blk.width) || !isPositiveInt(blk.height)) errors.push(`block ${blk.blockId} invalid width/height`)
      }
    }
  }

  // —— B 数据集：练习选择题 + 保真约束 ——
  const quizIds = new Set<string>()
  const usedUnitIds = new Set<string>()
  const bankByUnit = new Map<string, any>()
  for (const u of asArray<any>(b.bank)) if (isNonEmpty(u?.unitId)) bankByUnit.set(u.unitId, u)
  for (const q of asArray<any>(b.quiz)) {
    if (!isNonEmpty(q?.id)) { errors.push('quiz missing id'); continue }
    if (quizIds.has(q.id)) errors.push(`duplicate quiz id: ${q.id}`)
    quizIds.add(q.id)
    if (!isNonEmpty(q?.unitId) || !unitIds.has(q.unitId)) errors.push(`quiz ${q.id} unresolved unitId`)
    if (usedUnitIds.has(q.unitId)) errors.push(`quiz ${q.id} duplicate unitId mapping`)
    usedUnitIds.add(q.unitId)
    if (!q?.kind || !QUIZ_KINDS.includes(q.kind)) errors.push(`quiz ${q.id} invalid kind`)
    if (!q?.difficulty || !DIFFICULTIES.includes(q.difficulty)) errors.push(`quiz ${q.id} invalid difficulty`)
    const options = asArray<any>(q?.options)
    if (options.length < 2) { errors.push(`quiz ${q.id} options < 2`); continue }
    const optionKeys = new Set<string>()
    const optionByKey = new Map<string, { text: string; origin: string; sourceRef: string | null }>()
    const sourceTexts: string[] = []
    for (const o of options) {
      if (!isNonEmpty(o?.key)) errors.push(`quiz ${q.id} option missing key`)
      else if (optionKeys.has(o.key)) errors.push(`quiz ${q.id} duplicate option key`)
      else optionKeys.add(o.key)
      if (!isNonEmpty(o?.text)) errors.push(`quiz ${q.id} option empty text`)
      if (o?.origin !== 'source' && o?.origin !== 'llm') errors.push(`quiz ${q.id} invalid option origin`)
      if (o?.origin === 'source') {
        if (!isNonEmpty(o?.sourceRef)) errors.push(`quiz ${q.id} source option missing sourceRef`)
        if (isNonEmpty(o?.text)) sourceTexts.push(o.text)
      }
      if (isNonEmpty(o?.key)) {
        optionByKey.set(o.key, { text: isNonEmpty(o?.text) ? o.text : '', origin: String(o?.origin), sourceRef: isNonEmpty(o?.sourceRef) ? o.sourceRef : null })
      }
    }
    const keys = asArray<string>(q?.answerKeys)
    if (keys.length === 0) errors.push(`quiz ${q.id} empty answerKeys`)
    for (const k of keys) if (!optionKeys.has(k)) errors.push(`quiz ${q.id} answerKey ${k} not in options`)
    if (q.kind === 'single' && keys.length !== 1) errors.push(`quiz ${q.id} single needs 1 answerKey`)
    if (q.kind === 'multiple' && keys.length < 2) errors.push(`quiz ${q.id} multiple needs >=2 answerKeys`)
    if (q.kind === 'judge' && (keys.length !== 1 || options.length !== 2)) errors.push(`quiz ${q.id} judge needs 2 options and 1 answerKey`)

    const source = bankByUnit.get(q.unitId)
    if (q.kind === 'judge') {
      const correct = keys.length > 0 ? optionByKey.get(keys[0]) : undefined
      if (!correct || !correct.sourceRef) errors.push(`quiz ${q.id} judge correct option needs sourceRef`)
      const originalConclusion = `${String(source?.analysis ?? '')}\n${String(source?.answer ?? '')}`
      if (!isNonEmpty(q?.analysis) || !originalConclusion.includes(String(q.analysis))) {
        errors.push(`quiz ${q.id} judge analysis must contain literal source conclusion`)
      }
      for (const o of optionByKey.values()) {
        if (o.text !== '正确' && o.text !== '错误') errors.push(`quiz ${q.id} judge option must be 正确/错误`)
      }
    } else if (source) {
      const original = `${String(source.answer ?? '')}\n${String(source.analysis ?? '')}`
      for (const text of sourceTexts) if (!original.includes(text)) errors.push(`quiz ${q.id} source option not literal: ${text}`)
      for (const k of keys) {
        const opt = optionByKey.get(k)
        // 正确项允许来自 LLM：原文答案缺失或为占位符（如 "**"）时，由模型依据题干
        // 补全并标注正确项，origin=llm。此处仅校验文本非空；
        // source 类选项仍受上方「source option not literal」逐字引用校验约束。
        if (opt && !isNonEmpty(opt.text)) errors.push(`quiz ${q.id} answerKey ${k} has empty text`)
      }
    }
    const gen = q?.generation
    if (!gen || !isNonEmpty(gen?.typeReason)) errors.push(`quiz ${q.id} missing typeReason`)
    if (!gen || !Array.isArray(gen?.distractorStrategy) || gen.distractorStrategy.length === 0) {
      errors.push(`quiz ${q.id} missing distractorStrategy`)
    }
    if (!gen || !['high', 'medium', 'low'].includes(String(gen?.confidence))) {
      errors.push(`quiz ${q.id} invalid confidence`)
    }
  }

  // —— skipped 引用 ——
  for (const s of asArray<any>(b.skipped)) {
    if (!isNonEmpty(s?.unitId) || !unitIds.has(s.unitId)) errors.push(`skipped unresolved unitId: ${String(s?.unitId)}`)
  }

  // —— 计数一致性 ——
  const counts = b.counts as any
  if (!counts) errors.push('missing counts')
  else {
    if (counts.units !== unitIds.size) errors.push(`counts.units mismatch: ${counts.units} vs ${unitIds.size}`)
    if (counts.quiz !== quizIds.size) errors.push(`counts.quiz mismatch: ${counts.quiz} vs ${quizIds.size}`)
    if (counts.skipped !== asArray(b.skipped).length) errors.push(`counts.skipped mismatch`)
    if (counts.topics !== topicIds.size) errors.push(`counts.topics mismatch: ${counts.topics} vs ${topicIds.size}`)
  }

  return { valid: errors.length === 0, errors }
}

/**
 * 导出 / 落库闸门：在 L2 契约校验之外，额外拒绝「未生成的占位题」。
 *
 * 解析产物（generation.method === 'placeholder'）是合法的中间态，能通过 validateBundle；
 * 但它只有「A 正确项 + B 占位干扰项」，正确项常是 `**` 之类的占位符。
 * 若跳过②直接导出 / 上传云端，会把脏题写进正式题库，故出口必须单独设闸。
 *
 * 与 validateBundle 分开是刻意的：不改变解析中间态的既有校验契约（tests/parser-to-bundle 依赖它）。
 */
export function validateExportBundle(raw: unknown): ValidationResult {
  const errors = [...validateBundle(raw).errors]
  const placeholders = asArray<any>((raw as Partial<BundleManifest>)?.quiz).filter(
    (q) => q?.generation?.method === 'placeholder'
  )
  if (placeholders.length > 0) {
    const ids = placeholders.slice(0, 5).map((q) => String(q?.id ?? '?')).join(', ')
    errors.push(
      `存在 ${placeholders.length} 道未生成的占位题（method=placeholder），禁止导出/上传；` +
        `请先执行②生成练习题。题 id：${ids}${placeholders.length > 5 ? ' …' : ''}`
    )
  }
  return { valid: errors.length === 0, errors }
}
