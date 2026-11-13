/**
 * Bundle 访问层（docs/data-model.md §9 的入库闸门 + §8 的引用完整性）。
 *
 * 职责：
 * 1. 校验未知输入并收窄为 Bundle（禁止 any）；
 * 2. 构建内存索引，供上层 O(1) 查询，避免每次线性扫描；
 * 3. 统一数据源切换点：当前用契约样本，真实 Bundle 接入时只替换 loadBundle 的实现。
 *
 * 设计原则：上层（业务逻辑 / hooks / 页面）一律通过本模块取数，
 * 不直接 import 样本、不直接解析 JSON，保证「换真实数据不改下游」。
 */
import { BUNDLE_SAMPLE } from '@/mock/bundle-sample'
import type {
  BankUnit,
  Bundle,
  BundleIndex,
  BundleManifest,
  Category,
  CategoryKey,
  ContentBlock,
  MediaAsset,
  QuizItem,
  Topic
} from '@/types'

// 索引结构定义在类型层（@/types），此处 re-export 保持访问层出口完整
export type { BundleIndex } from '@/types'

/** 校验结果：valid=false 时 errors 列出全部不合规项，便于落 validation.json */
export interface ValidationResult {
  valid: boolean
  errors: string[]
}

/** 一级分类固定枚举，与 docs/data-model.md §2.1 一致 */
const CATEGORY_KEYS: readonly CategoryKey[] = ['frontend', 'backend', 'ai', 'scenario']

/** 合法题型枚举 */
const QUIZ_KINDS = ['single', 'multiple', 'judge'] as const

/** 合法块类型枚举 */
const BLOCK_KINDS = ['text', 'code', 'table', 'image', 'chart', 'math', 'footnote', 'unknown'] as const

/** 合法难度枚举（与 domain.ts 的 Difficulty 一致） */
const DIFFICULTIES = ['easy', 'medium', 'hard'] as const

/** 配置条数上下限，与 §6.2 一致 */
export const QUIZ_COUNT_MIN = 1
export const QUIZ_COUNT_MAX = 60

/**
 * 判断未知值是否为非空字符串。
 * @param v - 待判定的未知值
 * @returns 为非空字符串时返回 true
 */
function isNonEmpty(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0
}

/**
 * 判断未知值是否为非负整数。
 * @param v - 待判定的未知值
 * @returns 为 ≥0 整数时返回 true
 */
function isNonNegativeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0
}

/**
 * 判断未知值是否为正整数。
 * @param v - 待判定的未知值
 * @returns 为 ≥1 整数时返回 true
 */
function isPositiveInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1
}

/**
 * 把值安全转为数组：非数组返回空数组，避免脏数据导致运行时崩溃。
 * @param v - 未知值
 * @returns 数组或空数组
 */
function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}

/**
 * 校验 Bundle 契约（docs/data-model.md §9）。
 *
 * 覆盖：版本格式、必填、唯一、外键引用、保真、题型与选项、媒体、计数一致性。
 * 校验失败不抛异常，返回逐项错误列表，便于生成 validation.json.rejected[]。
 *
 * @param raw - 未知来源的 Bundle 数据（JSON.parse 结果 / 云端返回值）
 * @returns 校验结果；valid=false 时 errors 含全部不合规项
 * @throws 无；任何异常都在内部收敛为 errors 项
 */
export function validateBundle(raw: unknown): ValidationResult {
  const errors: string[] = []
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: ['bundle must be an object'] }
  }
  const b = raw as Partial<BundleManifest>

  // —— 版本与主数据 ——
  if (!isNonEmpty(b.schemaVersion) || !/^\d+\.\d+\.\d+$/.test(b.schemaVersion)) {
    errors.push('invalid schemaVersion')
  }
  if (!isNonEmpty(b.docId)) errors.push('missing docId')
  if (!isNonEmpty(b.sourceFile)) errors.push('missing sourceFile')
  if (!isNonEmpty(b.parserVersion)) errors.push('missing parserVersion')
  if (!isNonEmpty(b.mediaBase)) errors.push('missing mediaBase')

  const categories = asArray(b.categories)
  const topics = asArray(b.topics)
  const media = asArray(b.media)
  const bank = asArray(b.bank)
  const quiz = asArray(b.quiz)
  const skipped = asArray(b.skipped)

  if (categories.length !== 4) errors.push(`categories length must be 4, got ${categories.length}`)

  // —— 唯一性 + 分类白名单 ——
  const categoryKeys = new Set<string>()
  for (const c of categories) {
    const item = c as Partial<Category>
    if (!isNonEmpty(item.key) || !CATEGORY_KEYS.includes(item.key as CategoryKey)) {
      errors.push(`invalid category key: ${String(item.key)}`)
    } else if (categoryKeys.has(item.key)) {
      errors.push(`duplicate category key: ${item.key}`)
    } else {
      categoryKeys.add(item.key)
    }
  }

  const topicIds = new Set<string>()
  for (const t of topics) {
    const item = t as Partial<Topic>
    if (!isNonEmpty(item.id)) {
      errors.push('topic missing id')
      continue
    }
    if (topicIds.has(item.id)) errors.push(`duplicate topic id: ${item.id}`)
    topicIds.add(item.id)
    if (!item.categoryKey || !categoryKeys.has(item.categoryKey)) {
      errors.push(`topic ${item.id} has unresolved categoryKey`)
    }
    if (!isPositiveInt(item.partOrder)) errors.push(`topic ${item.id} invalid partOrder`)
    if (item.docId !== b.docId) errors.push(`topic ${item.id} docId mismatch`)
  }

  const assetIds = new Set<string>()
  for (const m of media) {
    const item = m as Partial<MediaAsset>
    if (!isNonEmpty(item.assetId)) {
      errors.push('media missing assetId')
      continue
    }
    if (assetIds.has(item.assetId)) errors.push(`duplicate assetId: ${item.assetId}`)
    assetIds.add(item.assetId)
    if (!isPositiveInt(item.width) || !isPositiveInt(item.height)) {
      errors.push(`media ${item.assetId} invalid dimensions`)
    }
    if (!isPositiveInt(item.bytes)) errors.push(`media ${item.assetId} invalid bytes`)
  }

  // —— A 数据集：保真题库 ——
  const unitIds = new Set<string>()
  const blockIds = new Set<string>()
  for (const u of bank) {
    const item = u as Partial<BankUnit>
    if (!isNonEmpty(item.unitId)) {
      errors.push('bank unit missing unitId')
      continue
    }
    if (unitIds.has(item.unitId)) errors.push(`duplicate unitId: ${item.unitId}`)
    unitIds.add(item.unitId)
    if (!isNonEmpty(item.topicId) || !topicIds.has(item.topicId)) {
      errors.push(`unit ${item.unitId} unresolved topicId`)
    }
    if (!item.categoryKey || !categoryKeys.has(item.categoryKey)) {
      errors.push(`unit ${item.unitId} unresolved categoryKey`)
    }
    if (!isPositiveInt(item.order)) errors.push(`unit ${item.unitId} invalid order`)
    if (!isNonEmpty(item.title)) errors.push(`unit ${item.unitId} empty title`)
    if (typeof item.answer !== 'string' || typeof item.analysis !== 'string') {
      errors.push(`unit ${item.unitId} answer/analysis must be string`)
    }
    const range = item.sourceRange
    if (!range || !isPositiveInt(range.startLine) || !isPositiveInt(range.endLine) || range.endLine < range.startLine) {
      errors.push(`unit ${item.unitId} invalid sourceRange`)
    }
    if (!Array.isArray(item.blocks)) {
      errors.push(`unit ${item.unitId} blocks must be array`)
      continue
    }
    let prevOrder = -1
    for (const blk of item.blocks) {
      const block = blk as Partial<ContentBlock>
      if (!isNonEmpty(block.blockId)) {
        errors.push(`unit ${item.unitId} block missing blockId`)
        continue
      }
      if (blockIds.has(block.blockId)) errors.push(`duplicate blockId: ${block.blockId}`)
      blockIds.add(block.blockId)
      if (!block.kind || !BLOCK_KINDS.includes(block.kind as (typeof BLOCK_KINDS)[number])) {
        errors.push(`block ${block.blockId} invalid kind`)
      }
      if (!isNonNegativeInt(block.order) || (block.order as number) <= prevOrder) {
        errors.push(`block ${block.blockId} order must strictly increase`)
      }
      prevOrder = typeof block.order === 'number' ? block.order : prevOrder
      if (typeof block.raw !== 'string' || !isNonEmpty(block.hash)) {
        errors.push(`block ${block.blockId} raw/hash invalid`)
      }
      // 块载荷必须与 ContentBlock 判别联合一致（防止适配层字段名漂移）
      if (block.kind === 'code') {
        if (typeof block.code !== 'string' || !String(block.code).trim()) {
          errors.push(`block ${block.blockId} code block missing code`)
        }
      }
      if (block.kind === 'table') {
        const rows = block.rows as unknown
        if (!Array.isArray(rows) || (rows as unknown[]).length < 2) {
          errors.push(`block ${block.blockId} table needs >=2 rows`)
        } else if (!(rows as unknown[]).every((r) => Array.isArray(r))) {
          errors.push(`block ${block.blockId} table rows must be 2D`)
        }
      }
      // image/chart 必须提供可解析的 assetId 与合法尺寸
      if (block.kind === 'image' || block.kind === 'chart') {
        const ref = (block as { assetId?: unknown }).assetId
        if (!isNonEmpty(ref) || !assetIds.has(ref)) {
          errors.push(`block ${block.blockId} unresolved assetId`)
        }
        if (!isPositiveInt((block as { width?: unknown }).width) || !isPositiveInt((block as { height?: unknown }).height)) {
          errors.push(`block ${block.blockId} invalid width/height`)
        }
      }
    }
  }

  // —— B 数据集：练习选择题 + 保真约束 ——
  const quizIds = new Set<string>()
  const usedUnitIds = new Set<string>()
  const bankByUnitIdForCheck = new Map<string, Partial<BankUnit>>()
  for (const u of bank) {
    const item = u as Partial<BankUnit>
    if (isNonEmpty(item.unitId)) bankByUnitIdForCheck.set(item.unitId, item)
  }
  for (const q of quiz) {
    const item = q as Partial<QuizItem>
    if (!isNonEmpty(item.id)) {
      errors.push('quiz item missing id')
      continue
    }
    if (quizIds.has(item.id)) errors.push(`duplicate quiz id: ${item.id}`)
    quizIds.add(item.id)
    if (!isNonEmpty(item.unitId) || !unitIds.has(item.unitId)) {
      errors.push(`quiz ${item.id} unresolved unitId`)
    }
    if (usedUnitIds.has(item.unitId as string)) {
      errors.push(`quiz ${item.id} duplicate unitId mapping`)
    }
    usedUnitIds.add(item.unitId as string)
    if (!item.kind || !QUIZ_KINDS.includes(item.kind as (typeof QUIZ_KINDS)[number])) {
      errors.push(`quiz ${item.id} invalid kind`)
    }
    if (!item.difficulty || !DIFFICULTIES.includes(item.difficulty as (typeof DIFFICULTIES)[number])) {
      errors.push(`quiz ${item.id} invalid difficulty`)
    }
    const options = asArray(item.options)
    if (options.length < 2) {
      errors.push(`quiz ${item.id} options < 2`)
      continue
    }
    const optionKeys = new Set<string>()
    const optionByKey = new Map<string, { text: string; origin: string; sourceRef: string | null }>()
    const sourceTexts: string[] = []
    for (const o of options) {
      const opt = o as { key?: unknown; text?: unknown; origin?: unknown; sourceRef?: unknown }
      if (!isNonEmpty(opt.key)) errors.push(`quiz ${item.id} option missing key`)
      else if (optionKeys.has(opt.key)) errors.push(`quiz ${item.id} duplicate option key`)
      else optionKeys.add(opt.key)
      if (!isNonEmpty(opt.text)) errors.push(`quiz ${item.id} option empty text`)
      if (opt.origin !== 'source' && opt.origin !== 'llm') {
        errors.push(`quiz ${item.id} invalid option origin`)
      }
      if (opt.origin === 'source') {
        if (!isNonEmpty(opt.sourceRef)) errors.push(`quiz ${item.id} source option missing sourceRef`)
        if (isNonEmpty(opt.text)) sourceTexts.push(opt.text)
      }
      if (isNonEmpty(opt.key)) {
        optionByKey.set(opt.key, {
          text: isNonEmpty(opt.text) ? opt.text : '',
          origin: String(opt.origin),
          sourceRef: isNonEmpty(opt.sourceRef) ? opt.sourceRef : null
        })
      }
    }
    const keys = asArray(item.answerKeys) as string[]
    if (keys.length === 0) errors.push(`quiz ${item.id} empty answerKeys`)
    for (const k of keys) {
      if (!optionKeys.has(k)) errors.push(`quiz ${item.id} answerKey ${k} not in options`)
    }
    if (item.kind === 'single' && keys.length !== 1) errors.push(`quiz ${item.id} single needs 1 answerKey`)
    if (item.kind === 'multiple' && keys.length < 2) errors.push(`quiz ${item.id} multiple needs >=2 answerKeys`)
    if (item.kind === 'judge' && (keys.length !== 1 || options.length !== 2)) {
      errors.push(`quiz ${item.id} judge needs 2 options and 1 answerKey`)
    }

    const source = bankByUnitIdForCheck.get(item.unitId as string)
    if (item.kind === 'judge') {
      // §4.4 例外：选项为「正确/错误」规范化标签，保真由 sourceRef + analysis 承载
      const correct = keys.length > 0 ? optionByKey.get(keys[0]) : undefined
      if (!correct || !correct.sourceRef) {
        errors.push(`quiz ${item.id} judge correct option needs sourceRef`)
      }
      const originalConclusion = `${String(source?.analysis ?? '')}\n${String(source?.answer ?? '')}`
      if (!isNonEmpty(item.analysis) || !originalConclusion.includes(String(item.analysis))) {
        errors.push(`quiz ${item.id} judge analysis must contain literal source conclusion`)
      }
      for (const o of optionByKey.values()) {
        if (o.text !== '正确' && o.text !== '错误') {
          errors.push(`quiz ${item.id} judge option must be 正确/错误`)
        }
      }
    } else if (source) {
      // 单选/多选：正确项文本必须是答案/解析的逐字子串
      const original = `${String(source.answer ?? '')}\n${String(source.analysis ?? '')}`
      for (const text of sourceTexts) {
        if (!original.includes(text)) errors.push(`quiz ${item.id} source option not literal: ${text}`)
      }
      for (const k of keys) {
        const opt = optionByKey.get(k)
        // 正确项允许来自 LLM：原文答案缺失或为占位符（如 "**"）时，由模型依据题干
        // 补全并标注正确项，origin=llm。此处仅校验文本非空；
        // source 类选项仍受上方「source option not literal」逐字引用校验约束。
        if (opt && !isNonEmpty(opt.text)) errors.push(`quiz ${item.id} answerKey ${k} has empty text`)
      }
    }
    const gen = item.generation as { typeReason?: unknown; distractorStrategy?: unknown; confidence?: unknown } | undefined
    if (!gen || !isNonEmpty(gen.typeReason)) errors.push(`quiz ${item.id} missing typeReason`)
    if (!gen || !Array.isArray(gen.distractorStrategy) || gen.distractorStrategy.length === 0) {
      errors.push(`quiz ${item.id} missing distractorStrategy`)
    }
    if (!gen || !['high', 'medium', 'low'].includes(String(gen.confidence))) {
      errors.push(`quiz ${item.id} invalid confidence`)
    }
  }

  // —— skipped 引用 ——
  for (const s of skipped) {
    const item = s as { unitId?: unknown }
    if (!isNonEmpty(item.unitId) || !unitIds.has(item.unitId)) {
      errors.push(`skipped unresolved unitId: ${String(item.unitId)}`)
    }
  }

  // —— 计数一致性 ——
  const counts = b.counts as Partial<Record<keyof Bundle['counts'], unknown>> | undefined
  if (!counts) {
    errors.push('missing counts')
  } else {
    if (counts.units !== bank.length) errors.push('counts.units mismatch')
    if (counts.quiz !== quiz.length) errors.push('counts.quiz mismatch')
    if (counts.skipped !== skipped.length) errors.push('counts.skipped mismatch')
    if (counts.media !== media.length) errors.push('counts.media mismatch')
    if (counts.topics !== topics.length) errors.push('counts.topics mismatch')
    if (!isNonNegativeInt(counts.dropped)) errors.push('counts.dropped invalid')
  }

  return { valid: errors.length === 0, errors }
}

/**
 * 构建内存索引（O(n) 一次，后续查询 O(1)）。
 * @param bundle - 已通过 validateBundle 的 Bundle
 * @returns 含正排与倒排映射的索引对象
 * @throws 无；未校验数据也可建索引，但调用方应先校验
 */
export function buildIndex(bundle: Bundle): BundleIndex {
  const bankByUnitId = new Map<string, BankUnit>()
  const quizByUnitId = new Map<string, QuizItem>()
  const topicById = new Map<string, Topic>()
  const categoryByKey = new Map<CategoryKey, Category>()
  const mediaByAssetId = new Map<string, MediaAsset>()
  const blockByBlockId = new Map<string, ContentBlock>()
  const bankByTopicId = new Map<string, BankUnit[]>()
  const quizByTopicId = new Map<string, QuizItem[]>()
  const bankByCategoryKey = new Map<CategoryKey, BankUnit[]>()
  const quizByCategoryKey = new Map<CategoryKey, QuizItem[]>()

  for (const c of bundle.categories) categoryByKey.set(c.key, c)
  for (const t of bundle.topics) topicById.set(t.id, t)
  for (const m of bundle.media) mediaByAssetId.set(m.assetId, m)

  /**
   * 向倒排表追加一项。
   * @param map - 目标倒排表
   * @param key - 分组键
   * @param value - 待追加值
   */
  const push = <T>(map: Map<string, T[]>, key: string, value: T): void => {
    const list = map.get(key)
    if (list) list.push(value)
    else map.set(key, [value])
  }

  for (const u of bundle.bank) {
    bankByUnitId.set(u.unitId, u)
    push(bankByTopicId, u.topicId, u)
    push(bankByCategoryKey, u.categoryKey, u)
    for (const blk of u.blocks) blockByBlockId.set(blk.blockId, blk)
  }
  for (const q of bundle.quiz) {
    quizByUnitId.set(q.unitId, q)
    push(quizByTopicId, q.topicId, q)
    push(quizByCategoryKey, q.categoryKey, q)
  }

  return {
    bundle,
    bankByUnitId,
    quizByUnitId,
    topicById,
    categoryByKey,
    mediaByAssetId,
    blockByBlockId,
    bankByTopicId,
    quizByTopicId,
    bankByCategoryKey,
    quizByCategoryKey
  }
}

/** 模块级索引缓存：Bundle 只读且不可变，避免重复构建 */
let cachedIndex: BundleIndex | null = null

/**
 * 加载 Bundle（当前为契约样本；真实数据接入时仅替换此函数实现）。
 *
 * 加载后先跑 validateBundle 闸门：不合规数据不进入下游，并明确报错上下文。
 *
 * @returns 已校验并建好索引的 BundleIndex
 * @throws Error 当契约样本或真实 Bundle 未通过校验时，携带逐项错误
 */
export function loadBundle(): BundleIndex {
  if (cachedIndex) return cachedIndex
  const check = validateBundle(BUNDLE_SAMPLE)
  if (!check.valid) {
    throw new Error(`[bundle] contract validation failed: ${check.errors.join('; ')}`)
  }
  cachedIndex = buildIndex(BUNDLE_SAMPLE)
  return cachedIndex
}

/**
 * 用真实 Bundle 替换数据源（上传后调用），并重建索引。
 * @param raw - 未知来源的 Bundle 数据
 * @returns 新索引
 * @throws Error 校验失败时抛出，且不改动现有缓存
 */
export function replaceBundle(raw: unknown): BundleIndex {
  const check = validateBundle(raw)
  if (!check.valid) {
    throw new Error(`[bundle] rejected: ${check.errors.join('; ')}`)
  }
  cachedIndex = buildIndex(raw as Bundle)
  return cachedIndex
}

/**
 * 清空索引缓存（仅用于测试与数据源重置）。
 * @returns 无返回值
 */
export function resetBundle(): void {
  cachedIndex = null
}
