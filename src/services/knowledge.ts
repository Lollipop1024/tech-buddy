/**
 * 知识库服务层：目录校验、检索与本地用户态。
 *
 * 职责边界：
 * - 服务端内容经 callCloud('getCatalog') 获取，失败回退本地种子 JSON；
 * - 所有云端/本地数据在进入 hooks 前必须过 normalizeCatalog 运行时闸门；
 * - 收藏与阅读历史属于本地用户态，单一存储键 app:knowledge-state。
 * 领域契约见 docs/data-model.md，类型见 src/types/knowledge.ts。
 */
import Taro from '@tarojs/taro'
import seedCatalog from '@/mock/knowledge-catalog.json'
import {
  HIGHLIGHT_RENDERER_VERSION,
  USER_STATE_ACCEPTED_VERSIONS,
  USER_STATE_SCHEMA_VERSION
} from '@/types/knowledge'
import { buildFavoriteSnapshot, findFavoriteIdsForEntry, isFavoriteEntry, resolveFavorites } from '@/utils/favorite-resolve'
import { rankByRelevance } from '@/utils/search-relevance'
import {
  localDateKey,
  migrateDailyReadsFromHistory,
  normalizeDailyReads
} from '@/utils/reading-calendar'
import { callCloud } from './cloud'
import type {
  CatalogLoadInfo,
  CatalogStats,
  ContentBlock,
  CategoryView,
  Direction,
  DirectionAnswers,
  DirectionAnswersResult,
  DirectionId,
  DirectionView,
  EntryAnswerPayload,
  EntryAnswerResult,
  FavoriteSnapshot,
  KnowledgeCatalog,
  KnowledgeCategory,
  KnowledgeEntry,
  HighlightToken,
  HighlightedBlock,
  KnowledgeSection,
  MermaidDiagram,
  ReadingProgress,
  SectionView,
  SortMode,
  UserKnowledgeState
} from '@/types/knowledge'

/** 本地用户态存储键（单一键，旧 app:user-state 不再读取） */
export const STORAGE_KNOWLEDGE_STATE = 'app:knowledge-state'
/** 当前目录 schema 主版本；不一致时拒绝加载，避免字段缺失导致渲染异常 */
export const CATALOG_SCHEMA_VERSION = '1.0.0'
/** 收藏上限：防止本地存储无限膨胀 */
const MAX_FAVORITES = 500
/** 阅读历史上限 */
const MAX_HISTORY = 100
/**
 * 当前阅读记录上限：为多题库/多用户作用域留出空间，同时防止本地存储膨胀。
 * 8 条远大于当前四方向，超出后按 updatedAt 保留最新。
 */
const MAX_READING_RECORDS = 8
/** 未登录用户的本地作用域标识；与 UserKnowledgeState.readingRecords[].ownerKey 一致 */
export const LOCAL_OWNER_KEY = 'local'
/** 单条正文最多携带的图表产物数，防止目录体积膨胀 */
const MAX_DIAGRAMS_PER_ENTRY = 20
/** 单张 SVG data URI 的字符上限，与构建脚本保持一致 */
const MAX_DIAGRAM_SVG_CHARS = 256 * 1024
/** 图表 SVG data URI 的固定前缀 */
const DIAGRAM_SVG_PREFIX = 'data:image/svg+xml;charset=utf-8,'
/** 单条最多携带的高亮代码块数 */
const MAX_HIGHLIGHTED_BLOCKS = 50
/** 单块高亮 token 数量上限：与构建期 code-highlight.mjs、云函数 catalog.js 三处对齐 */
const MAX_HIGHLIGHT_TOKENS = 2000
/** 单块高亮文本总字符上限 */
const MAX_HIGHLIGHT_TEXT_CHARS = 64 * 1024
/** 单条最多携带的内容块数；与云函数 catalog.js 同口径 */
const MAX_CONTENT_BLOCKS = 100
/** 单个内容块正文字符上限 */
const MAX_BLOCK_BODY_CHARS = 32 * 1024
/** 单条所有内容块正文的字符总量上限，防止 blocks 与 answer 重复导致分片膨胀 */
const MAX_CONTENT_BLOCKS_TOTAL_CHARS = 512 * 1024

/** 目录加载结果：数据与诊断分离，页面可显式提示数据来源 */
export interface CatalogResult {
  catalog: KnowledgeCatalog
  info: CatalogLoadInfo
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function optionalString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** 日期格式闸门：只接受 YYYY-MM-DD，非法值回退到空串而不阻断加载 */
function dateString(value: unknown): string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ''
}

function positiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1
}

/** 非负整数闸门：内容块的序号与围栏偏移允许 0 */
function nonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

/**
 * 校验并归一化通用内容块。
 * 未知 `type` 原样保留（端上按 body 回退渲染），只检查结构形状与体积，
 * 避免新增内容类型时又要改端上校验逻辑。
 * @param raw - 未知来源的 blocks 字段，undefined 表示旧数据
 * @returns 归一化后的块数组；无有效块时返回 undefined
 */
function normalizeContentBlocks(raw: unknown): ContentBlock[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw)) return undefined
  const blocks: ContentBlock[] = []
  let totalChars = 0
  for (const item of raw) {
    if (blocks.length >= MAX_CONTENT_BLOCKS) break
    if (!isRecord(item)) continue
    const type = nonEmptyString(item.type) ? item.type : ''
    const body = typeof item.body === 'string' ? item.body : ''
    if (!type || !body || body.length > MAX_BLOCK_BODY_CHARS) continue
    totalChars += body.length
    if (totalChars > MAX_CONTENT_BLOCKS_TOTAL_CHARS) break
    // meta 只保留简单标量，与类型注册表的约束一致，避免嵌套对象进入渲染层。
    const meta: Record<string, string | number | boolean> | undefined = isRecord(item.meta)
      ? Object.fromEntries(
          Object.entries(item.meta).filter(
            (entry): entry is [string, string | number | boolean] =>
              typeof entry[1] === 'string' || typeof entry[1] === 'number' || typeof entry[1] === 'boolean'
          )
        )
      : undefined
    blocks.push({
      id: nonEmptyString(item.id) ? item.id : `${type}-${nonNegativeInt(item.sourceLine) ? item.sourceLine : 0}-${body.length}`,
      type,
      sourceLine: nonNegativeInt(item.sourceLine) ? item.sourceLine : 0,
      meta,
      body,
      codeStartIndex: nonNegativeInt(item.codeStartIndex) ? item.codeStartIndex : 0,
      diagramStartIndex: nonNegativeInt(item.diagramStartIndex) ? item.diagramStartIndex : 0
    })
  }
  return blocks.length ? blocks : undefined
}

const DIRECTION_IDS: DirectionId[] = ['frontend', 'backend', 'ai', 'scenario']

/**
 * 判断未知值是否为合法方向 ID；路由 query 来自外部，必须先收窄再传给服务层。
 * @param value - 路由参数或运行时未知值
 * @returns 合法时为 DirectionId，否则 undefined
 */
export function asDirectionId(value: unknown): DirectionId | undefined {
  return typeof value === 'string' && DIRECTION_IDS.includes(value as DirectionId)
    ? (value as DirectionId)
    : undefined
}

/** 可选的方向数据：只保留合法项，缺失时返回 undefined，保持旧目录兼容 */
function normalizeDirections(raw: unknown): Direction[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const directions: Direction[] = []
  for (const item of raw) {
    if (!isRecord(item) || !DIRECTION_IDS.includes(item.id as DirectionId) || !nonEmptyString(item.name)) continue
    directions.push({
      id: item.id as DirectionId,
      name: String(item.name),
      order: positiveInt(item.order) ? Number(item.order) : directions.length + 1,
      summary: optionalString(item.summary),
      entryCount: positiveInt(item.entryCount) ? Number(item.entryCount) : undefined,
      sectionCount: positiveInt(item.sectionCount) ? Number(item.sectionCount) : undefined
    })
  }
  return directions.sort((a, b) => a.order - b.order)
}

/** 可选的章节数据：只保留合法项，不参与旧版必填校验 */
function normalizeSections(raw: unknown): KnowledgeSection[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const sections: KnowledgeSection[] = []
  for (const item of raw) {
    if (!isRecord(item) || !nonEmptyString(item.id) || !nonEmptyString(item.title)) continue
    if (!DIRECTION_IDS.includes(item.directionId as DirectionId)) continue
    sections.push({
      id: String(item.id),
      directionId: item.directionId as DirectionId,
      title: String(item.title),
      order: positiveInt(item.order) ? Number(item.order) : sections.length + 1,
      timeBudget: optionalString(item.timeBudget) || undefined,
      tier: optionalString(item.tier) || undefined,
      sourcePath: optionalString(item.sourcePath) || undefined,
      sourceHash: optionalString(item.sourceHash) || undefined
    })
  }
  return sections.sort((a, b) => a.order - b.order)
}

/**
 * 校验构建期图表产物；diagrams 是可选加速字段，非法项直接丢弃而不阻断目录加载。
 * @param raw - 未知来源的 diagrams 数组
 * @returns 合法产物数组；无合法项时返回 undefined，端上按源码展示
 */
function normalizeDiagrams(raw: unknown): MermaidDiagram[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const diagrams: MermaidDiagram[] = []
  const usedIndexes = new Set<number>()
  for (const item of raw) {
    if (!isRecord(item)) continue
    if (!Number.isInteger(item.index) || Number(item.index) < 0 || usedIndexes.has(Number(item.index))) continue
    if (!nonEmptyString(item.sourceHash) || !nonEmptyString(item.rendererVersion)) continue
    if (typeof item.svg !== 'string' || !item.svg.startsWith(DIAGRAM_SVG_PREFIX)) continue
    if (item.svg.length > MAX_DIAGRAM_SVG_CHARS) continue
    if (!positiveInt(item.width) || !positiveInt(item.height)) continue
    usedIndexes.add(Number(item.index))
    diagrams.push({
      index: Number(item.index),
      sourceHash: String(item.sourceHash),
      rendererVersion: String(item.rendererVersion),
      svg: item.svg,
      width: Number(item.width),
      height: Number(item.height)
    })
    if (diagrams.length >= MAX_DIAGRAMS_PER_ENTRY) break
  }
  return diagrams.length ? diagrams : undefined
}

/**
 * 校验构建期高亮产物：只接受纯文本 token 与白名单颜色，杜绝脚本与样式注入。
 * @param raw - 未知来源的 highlightedBlocks 数组
 * @returns 合法产物数组；无合法项时返回 undefined，端上按源码展示
 */
function normalizeHighlightedBlocks(raw: unknown): HighlightedBlock[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const blocks: HighlightedBlock[] = []
  const usedIndexes = new Set<number>()
  for (const item of raw) {
    if (!isRecord(item)) continue
    if (!Number.isInteger(item.index) || Number(item.index) < 0 || usedIndexes.has(Number(item.index))) continue
    if (!nonEmptyString(item.lang) || item.rendererVersion !== HIGHLIGHT_RENDERER_VERSION) continue
    if (!Array.isArray(item.tokens) || !item.tokens.length || item.tokens.length > MAX_HIGHLIGHT_TOKENS) continue
    const tokens: HighlightToken[] = []
    let isValid = true
    for (const token of item.tokens) {
      if (!isRecord(token) || typeof token.text !== 'string') {
        isValid = false
        break
      }
      if (typeof token.color !== 'string' || !/^#[\da-fA-F]{6}$/.test(token.color)) {
        isValid = false
        break
      }
      tokens.push({ text: token.text, color: token.color })
    }
    if (!isValid || tokens.reduce((sum, token) => sum + token.text.length, 0) > MAX_HIGHLIGHT_TEXT_CHARS) continue
    usedIndexes.add(Number(item.index))
    blocks.push({
      index: Number(item.index),
      lang: String(item.lang),
      tokens,
      rendererVersion: String(item.rendererVersion)
    })
    if (blocks.length >= MAX_HIGHLIGHTED_BLOCKS) break
  }
  return blocks.length ? blocks : undefined
}

/**
 * 运行时校验并归一化整包目录。
 * 云端返回结构与本地 JSON 都走此闸门；任何必填字段缺失都抛错，由调用方回退本地种子。
 * @param raw - 未知来源的目录对象
 * @returns 校验通过的只读语义目录
 * @throws 字段缺失、分类引用无效或序号重复时抛出 Error
 */
export function normalizeCatalog(raw: unknown): KnowledgeCatalog {
  if (!isRecord(raw)) throw new Error('目录根节点必须是对象')
  const meta = raw.meta
  if (!isRecord(meta) || !nonEmptyString(meta.title) || !nonEmptyString(meta.description)) {
    throw new Error('目录 meta 缺少标题或介绍')
  }
  if (meta.schemaVersion !== CATALOG_SCHEMA_VERSION) {
    throw new Error(`目录版本不兼容：${String(meta.schemaVersion)}`)
  }
  if (!Array.isArray(raw.categories) || !Array.isArray(raw.entries)) {
    throw new Error('目录缺少 categories 或 entries 数组')
  }

  const categoryIds = new Set<string>()
  const categories: KnowledgeCategory[] = raw.categories.map((item, index) => {
    if (!isRecord(item) || !/^[a-z0-9-]+$/.test(String(item.id ?? ''))) {
      throw new Error(`第 ${index + 1} 个分类 ID 非法`)
    }
    if (!nonEmptyString(item.name) || !positiveInt(item.order)) {
      throw new Error(`分类 ${String(item.id)} 缺少名称或顺序`)
    }
    if (categoryIds.has(String(item.id))) throw new Error(`分类 ID 重复：${String(item.id)}`)
    categoryIds.add(String(item.id))
    return {
      id: String(item.id),
      name: String(item.name),
      summary: optionalString(item.summary),
      order: Number(item.order),
      icon: optionalString(item.icon)
    }
  })

  const entryIds = new Set<string>()
  const orderByCategory = new Map<string, Set<number>>()
  const entries: KnowledgeEntry[] = raw.entries.map((item, index) => {
    if (!isRecord(item) || !nonEmptyString(item.id) || !nonEmptyString(item.title)) {
      throw new Error(`第 ${index + 1} 个条目缺少 ID 或标题`)
    }
    if (!categoryIds.has(String(item.categoryId))) {
      throw new Error(`条目 ${String(item.id)} 引用了不存在的分类`)
    }
    // 正文在云端骨架中可缺省：正文按方向分片存储，详情页按需拉取后填充。
    if (!positiveInt(item.order) || !positiveInt(item.minutes)) {
      throw new Error(`条目 ${String(item.id)} 的 order/minutes 非法`)
    }
    if (entryIds.has(String(item.id))) throw new Error(`条目 ID 重复：${String(item.id)}`)
    entryIds.add(String(item.id))
    const categoryId = String(item.categoryId)
    const orders = orderByCategory.get(categoryId) ?? new Set<number>()
    if (orders.has(Number(item.order))) {
      throw new Error(`分类 ${categoryId} 内条目序号重复：${String(item.order)}`)
    }
    orders.add(Number(item.order))
    orderByCategory.set(categoryId, orders)
    return {
      id: String(item.id),
      categoryId,
      title: String(item.title),
      summary: optionalString(item.summary),
      answer: optionalString(item.answer),
      blocks: normalizeContentBlocks(item.blocks),
      tags: Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === 'string') : [],
      order: Number(item.order),
      minutes: Number(item.minutes),
      updatedAt: dateString(item.updatedAt),
      source: optionalString(item.source),
      sourceHash: optionalString(item.sourceHash) || undefined,
      directionId: DIRECTION_IDS.includes(item.directionId as DirectionId)
        ? (item.directionId as DirectionId)
        : undefined,
      sectionId: optionalString(item.sectionId) || undefined,
      sectionTitle: optionalString(item.sectionTitle) || undefined,
      timeBudget: optionalString(item.timeBudget) || undefined,
      referenceCategoryId: optionalString(item.referenceCategoryId) || undefined,
      diagrams: normalizeDiagrams(item.diagrams),
      highlightedBlocks: normalizeHighlightedBlocks(item.highlightedBlocks)
    }
  })

  return {
    meta: {
      title: String(meta.title),
      description: String(meta.description),
      updatedAt: dateString(meta.updatedAt),
      schemaVersion: CATALOG_SCHEMA_VERSION
    },
    categories: categories.sort((a, b) => a.order - b.order),
    entries,
    directions: normalizeDirections(raw.directions),
    sections: normalizeSections(raw.sections)
  }
}

/**
 * 取得本地种子目录（离线兜底与开发期默认数据源）。
 * @returns 归一化后的目录
 */
export function loadLocalCatalog(): KnowledgeCatalog {
  return normalizeCatalog(seedCatalog)
}

/** 方向正文的模块级缓存：仅供管理/诊断的 getEntries 使用（端上正文禁止走整片返回） */
const answersCache = new Map<DirectionId, Promise<DirectionAnswers>>()
/**
 * 单条正文的模块级缓存：key 为 entryId（全局唯一），value 为正文载荷或 null。
 * 为什么按条缓存：分片整片返回会超 callFunction 1MB 上限，真机必然失败；按条返回后
 * 请求粒度与缓存粒度一致，列表预取与详情页加载命中同一项，不会重复请求。
 */
const entryAnswerCache = new Map<string, Promise<EntryAnswerPayload | null>>()

/**
 * 按条目拉取正文——端上详情页读取正文的唯一入口。
 * 云端骨架不含正文，进入详情页时按 directionId + entryId 精确拉取单条；
 * 未发布或条目不存在时返回 null，由 hook 区分提示「正文暂未发布」。
 * @param directionId - 已通过 asDirectionId 校验的合法方向 ID
 * @param entryId - 条目 ID
 * @returns 单条正文载荷；未找到时为 null
 * @throws 云函数调用失败时抛出 CloudError
 */
export async function loadEntryAnswer(
  directionId: DirectionId,
  entryId: string
): Promise<EntryAnswerPayload | null> {
  const cached = entryAnswerCache.get(entryId)
  if (cached) return cached
  const request = callCloud<EntryAnswerResult>('getEntry', { directionId, entryId })
    .then((result) => {
      const payload = result?.entry ?? null
      // 未找到不缓存：目录未就绪时可能用了错误的 hint 方向，目录返回后需按正确方向重试。
      if (!payload) entryAnswerCache.delete(entryId)
      return payload
    })
    .catch((error: unknown) => {
      // 拉取失败清缓存，允许详情页重试；错误继续抛给调用方展示网络失败态。
      entryAnswerCache.delete(entryId)
      throw error
    })
  entryAnswerCache.set(entryId, request)
  return request
}

/**
 * 跳转详情页前的即发即忘预取：列表项点击时提前拉取当前条正文，
 * 让「取目录」与「取正文」两条云端调用并行，消除详情页的串行瀑布。
 *
 * 为什么放在服务层：预取失败必须被吞掉（列表点击不能被网络错误阻断），
 * 真实加载仍由 useEntry 通过 loadEntryAnswer 完成并展示错误态；
 * 两者共享同一份 entryAnswerCache，因此预取不会造成重复请求。
 * @param directionId - 已通过 asDirectionId 校验的合法方向 ID
 * @param entryId - 目标条目 ID
 */
export function prefetchEntryAnswer(directionId: DirectionId, entryId: string): void {
  void loadEntryAnswer(directionId, entryId).catch(() => {
    // 预取失败静默：详情页会重新发起 loadEntryAnswer 并按自身逻辑提示。
  })
}

/**
 * 按方向拉取正文分片——仅供管理/诊断，端上正文禁止使用。
 * 分片体积已超 callFunction 1MB 返回上限（真机触发 -501000），保留仅为兼容旧调用方。
 * @param directionId - 方向 ID
 * @returns 该方向的正文映射（entryId → 正文载荷）
 * @throws 云函数调用失败时抛出 CloudError
 */
export async function loadDirectionAnswers(directionId: DirectionId): Promise<DirectionAnswers> {
  const cached = answersCache.get(directionId)
  if (cached) return cached
  const request = callCloud<DirectionAnswersResult>('getEntries', { directionId })
    .then((result) => result?.entries ?? {})
    .catch((error: unknown) => {
      // 拉取失败时清掉缓存，允许下次重试；错误继续抛给调用方。
      answersCache.delete(directionId)
      throw error
    })
  answersCache.set(directionId, request)
  return request
}

/**
 * 预取整方向正文（兼容旧调用方；新代码请使用 prefetchEntryAnswer）。
 * @param directionId - 已通过 asDirectionId 校验的合法方向 ID
 */
export function prefetchDirectionAnswers(directionId: DirectionId): void {
  void loadDirectionAnswers(directionId).catch(() => {
    // 预取失败静默：详情页会重新发起并按自身逻辑提示。
  })
}

/** 清空正文缓存：目录刷新或发布后调用，避免展示过期正文 */
export function clearAnswersCache(): void {
  answersCache.clear()
  entryAnswerCache.clear()
}

/**
 * 加载生效目录：优先云端已发布整包，失败时回退本地种子。
 * 不使用异常中断页面渲染，诊断信息由 info 返回并展示。
 */
export async function loadCatalog(): Promise<CatalogResult> {
  const fallback = (warning: string): CatalogResult => ({
    catalog: loadLocalCatalog(),
    info: { source: 'local', warning }
  })
  try {
    const remote = await callCloud<KnowledgeCatalog | null>('getCatalog')
    if (!remote) return fallback('云端暂无已发布内容，当前展示本地示例目录')
    return { catalog: normalizeCatalog(remote), info: { source: 'cloud', warning: null } }
  } catch (error) {
    // 技术细节只进日志，页面只展示可理解的用户提示（AGENTS.md §7.4）。
    // eslint-disable-next-line no-console
    console.warn('[catalog] 云端目录读取失败，已回退本地目录', error)
    return fallback('暂时无法连接云端，已显示本地内容')
  }
}

/**
 * 派生目录统计：分类数、条目数、各分类条目数与最近更新条目。
 * @param catalog - 生效目录
 * @param recentLimit - 最近更新条目数量，默认 6
 */
export function getCatalogStats(catalog: KnowledgeCatalog, recentLimit = 6): CatalogStats {
  const categoryCounts: Record<string, number> = {}
  for (const category of catalog.categories) categoryCounts[category.id] = 0
  // 方向计数以 directions 为骨架，旧目录缺 directions 时由条目的 directionId 兜底。
  const directionCounts: Record<string, number> = {}
  for (const direction of catalog.directions ?? []) directionCounts[direction.id] = 0
  for (const entry of catalog.entries) {
    categoryCounts[entry.categoryId] = (categoryCounts[entry.categoryId] ?? 0) + 1
    if (entry.directionId) directionCounts[entry.directionId] = (directionCounts[entry.directionId] ?? 0) + 1
  }
  const recentEntries = [...catalog.entries]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.order - b.order)
    .slice(0, recentLimit)
  return {
    categoryCount: catalog.categories.length,
    entryCount: catalog.entries.length,
    categoryCounts,
    directionCounts,
    sectionCount: catalog.sections?.length ?? 0,
    recentEntries
  }
}

/**
 * 按四方向汇总章节与条目，供首页方向卡片与专题页方向筛选使用。
 * @param catalog - 生效目录
 * @returns 按 order 升序的方向视图数组；旧目录无 directions 时返回空数组
 */
export function buildDirectionViews(catalog: KnowledgeCatalog): DirectionView[] {
  if (!catalog.directions?.length) return []
  return catalog.directions.map((direction) => {
    const sections = (catalog.sections ?? [])
      .filter((section) => section.directionId === direction.id)
      .sort((a, b) => a.order - b.order)
    const sectionIds = new Set(sections.map((section) => section.id))
    // 章节 ID 与 categoryId 一致；旧数据只有 categoryId 时按方向字段兜底。
    const entries = catalog.entries.filter(
      (entry) => sectionIds.has(entry.categoryId) || entry.directionId === direction.id
    )
    return { direction, sections, entries }
  })
}

/**
 * 构建章节视图：每条章节携带所属方向与自身条目，按章节 order 升序。
 * @param catalog - 生效目录
 * @param directionId - 可选方向筛选；为空表示全部方向
 */
export function buildSectionViews(catalog: KnowledgeCatalog, directionId = ''): SectionView[] {
  const directions = catalog.directions ?? []
  return (catalog.sections ?? [])
    .filter((section) => !directionId || section.directionId === directionId)
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((section) => ({
      section,
      direction: directions.find((item) => item.id === section.directionId) ?? null,
      entries: getCategoryEntries(catalog, section.id)
    }))
}

/** 按方向取条目，兼容没有 directions 字段但条目带 directionId 的旧目录 */
export function getDirectionEntries(catalog: KnowledgeCatalog, directionId: DirectionId): KnowledgeEntry[] {
  return catalog.entries.filter((entry) => entry.directionId === directionId)
}

/** 按章节 ID 取条目；章节 ID 即分类 ID，兼容旧目录 */
export function getSectionEntries(
  catalog: KnowledgeCatalog,
  sectionId: string,
  sort: SortMode = 'order'
): KnowledgeEntry[] {
  return getCategoryEntries(catalog, sectionId, sort)
}

/** 按方向 ID 取方向元信息 */
export function findDirection(catalog: KnowledgeCatalog, directionId: string): Direction | null {
  return catalog.directions?.find((item) => item.id === directionId) ?? null
}

/** 按章节 ID 取章节元信息 */
export function findSection(catalog: KnowledgeCatalog, sectionId: string): KnowledgeSection | null {
  return catalog.sections?.find((item) => item.id === sectionId) ?? null
}

/**
 * 列表摘要：数据集自动生成的「答案：…」与正文重复，展示时隐藏，改用章节名。
 * @param entry - 目录条目
 * @returns 适合列表展示的摘要，可能为空串
 */
/**
 * 清洗摘要中的 Markdown 标记：摘要取自原文片段，可能夹带围栏、表格分隔行、
 * <br/> 等标记；列表只展示可读文本，不展示源码语法。
 * @param raw - 目录条目中的摘要原文
 * @returns 清洗后的纯文本；内容过短时返回空串，由列表项隐藏摘要行
 */
function cleanSummaryText(raw: string): string {
  return raw
    // 去掉 Markdown 转义符，便于下一步识别表格分隔行
    .replace(/\\([|*-])/g, '$1')
    // 整行的代码围栏定界符（```mermaid / ~~~）
    .replace(/^\s*(`{3,}|~{3,})[^\n]*$/gm, ' ')
    // 表格分隔行：| --- | :---: | 或 |---|---|
    .replace(/(?:\|\s*:?-{3,}:?\s*){2,}\|?/g, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** mermaid/flowchart 源码片段的起始标记：命中后截断，图表内容交由详情页展示 */
const SUMMARY_DIAGRAM_MARK = /\b(?:```mermaid|~~~mermaid|mermaid\s+(?:flowchart|graph)|(?:flowchart|graph)\s+(?:TD|TB|LR|RL)\b)/i

/**
 * 清洗条目标题中的行内 Markdown 标记，供列表/详情等纯文本位置展示。
 * 解析器按约定逐字保留原文，源文档标题里的 `行内代码`、**粗体** 等标记会原样进入
 * entry.title；列表的 Text 组件不解析 Markdown，标记会直接暴露给读者。本函数只做
 * 展示层清洗：剥离标记保留内容，不改动目录数据与条目 ID。
 * @param raw - 条目标题原文
 * @returns 剥离行内标记后的标题；清洗后为空时回退原文，避免标题行消失
 */
export function displayTitle(raw: string): string {
  const cleaned = raw
    // 行内代码 `xxx`：反引号是源文档的 Markdown 标记，保留内容去掉定界符
    .replace(/`([^`]+)`/g, '$1')
    // 粗体 **xxx** / 斜体 *xxx* / 删除线 ~~xxx~~：先长标记后短标记，避免误配
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    // 图片 ![alt](src) 与链接 [text](url)：标题里只保留可读文本（alt / 链接文字）
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // 清洗后残余的独立定界符（如不成对的反引号）一并去掉
    .replace(/[*`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  // 异常输入兜底：清洗后为空说明原文全是标记，回退原文保证标题行不消失
  return cleaned || raw.trim() || raw
}

export function displaySummary(entry: KnowledgeEntry): string {
  const raw = entry.summary?.trim() ?? ''
  if (!raw || /^答案[：:]/.test(raw)) return ''
  const diagramIndex = raw.search(SUMMARY_DIAGRAM_MARK)
  const cleaned = cleanSummaryText(diagramIndex >= 0 ? raw.slice(0, diagramIndex) : raw)
  return cleaned.length >= 4 ? cleaned : ''
}

/**
 * 展示标签：过滤解析器写入的 ref:xxx 对齐标记（只在管理端有意义）。
 * @param entry - 目录条目
 * @returns 面向读者的标签数组，最多 3 条
 */
export function displayTags(entry: KnowledgeEntry): string[] {
  return entry.tags.filter((tag) => !tag.startsWith('ref:')).slice(0, 3)
}

/**
 * 构建专题索引视图：每个分类携带自己的条目，按 order 升序。
 * @param catalog - 生效目录
 */
export function buildCategoryViews(catalog: KnowledgeCatalog): CategoryView[] {
  return catalog.categories.map((category) => ({
    category,
    entries: catalog.entries
      .filter((entry) => entry.categoryId === category.id)
      .sort((a, b) => a.order - b.order)
  }))
}

/**
 * 查询单个分类的条目列表。
 * @param catalog - 生效目录
 * @param categoryId - 分类 ID
 * @param sort - 'order' 按序号（默认），'updated' 按更新日期倒序
 */
export function getCategoryEntries(
  catalog: KnowledgeCatalog,
  categoryId: string,
  sort: SortMode = 'order'
): KnowledgeEntry[] {
  const entries = catalog.entries.filter((entry) => entry.categoryId === categoryId)
  return sort === 'updated'
    ? entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.order - b.order)
    : entries.sort((a, b) => a.order - b.order)
}

/**
 * 按 ID 取条目；不存在时返回 null。
 */
export function findEntry(catalog: KnowledgeCatalog, entryId: string): KnowledgeEntry | null {
  return catalog.entries.find((entry) => entry.id === entryId) ?? null
}

/**
 * 关键词检索：标题、摘要、标签、章节名不区分大小写匹配。
 *
 * 命中集合不变；命中后按相关性排序（标题 > 标签 > 章节 > 摘要，见 utils/search-relevance.ts），
 * 让「标题即关键词」的条目排在最前，只在答案摘要里顺带提到关键词的条目沉底，
 * 避免搜 `jdk` 时 JDK 新特性条目和 HashMap 混在一起。
 * @param catalog - 生效目录
 * @param keyword - 检索词，空串表示不过滤
 * @param categoryId - 可选分类/章节 ID 过滤，为空表示全库
 * @param directionId - 可选方向过滤，为空表示全部方向
 */
export function searchEntries(
  catalog: KnowledgeCatalog,
  keyword: string,
  categoryId = '',
  directionId = ''
): KnowledgeEntry[] {
  const key = keyword.trim().toLowerCase()
  const matched = catalog.entries.filter((entry) => {
    if (categoryId && entry.categoryId !== categoryId) return false
    if (directionId && entry.directionId !== directionId) return false
    if (!key) return true
    const haystack = [entry.title, entry.summary, entry.sectionTitle ?? '', ...entry.tags]
      .join(' ')
      .toLowerCase()
    return haystack.includes(key)
  })
  // 只在有关键词时排序；空关键词（章节浏览/收藏页默认态）保持目录原顺序。
  return rankByRelevance(matched, key)
}

/**
 * 同分类内的上一篇 / 下一篇，用于详情页底部导航。
 * 同时返回当前位置与总数，供导航上方显示「第 N / M 篇」的位置指示。
 */
export function getNeighborEntries(
  catalog: KnowledgeCatalog,
  entry: KnowledgeEntry
): {
  previous: KnowledgeEntry | null
  next: KnowledgeEntry | null
  /** 当前条目在章节内的序号（从 1 开始）；未找到时为 0 */
  position: number
  /** 章节内条目总数 */
  total: number
} {
  const ordered = getCategoryEntries(catalog, entry.categoryId)
  const index = ordered.findIndex((item) => item.id === entry.id)
  return {
    previous: index > 0 ? ordered[index - 1] : null,
    next: index >= 0 && index < ordered.length - 1 ? ordered[index + 1] : null,
    position: index >= 0 ? index + 1 : 0,
    total: ordered.length
  }
}

/**
 * 生成题库标识：目录主版本 + 站点标题。
 * 为什么不取 updatedAt：内容更新不应让正在进行的阅读记录失效；站点标题变化才视为另一套题库。
 */
export function buildCatalogKey(catalog: KnowledgeCatalog): string {
  return `${catalog.meta.schemaVersion}|${catalog.meta.title}`
}

/** 生成阅读记录的复合键：用户作用域 + 题库标识，二者任一不同即隔离 */
export function readingRecordKey(ownerKey: string, catalogKey: string): string {
  return `${ownerKey}|${catalogKey}`
}

/**
 * 运行期形状闸门：只接受字段齐全且数值合法的快照，坏数据直接丢弃而不阻断页面。
 */
function normalizeReadingProgress(raw: unknown): ReadingProgress | null {
  if (!isRecord(raw)) return null
  if (!nonEmptyString(raw.catalogKey) || !nonEmptyString(raw.ownerKey) || !nonEmptyString(raw.entryId)) return null
  if (!DIRECTION_IDS.includes(raw.directionId as DirectionId)) return null
  if (typeof raw.sectionId !== 'string' || typeof raw.sectionTitle !== 'string') return null
  if (typeof raw.position !== 'number' || !Number.isFinite(raw.position) || raw.position < 0) return null
  if (typeof raw.total !== 'number' || !Number.isFinite(raw.total) || raw.total < 0) return null
  if (typeof raw.scrollTop !== 'number' || !Number.isFinite(raw.scrollTop) || raw.scrollTop < 0) return null
  if (typeof raw.updatedAt !== 'number' || !Number.isFinite(raw.updatedAt)) return null
  return {
    catalogKey: raw.catalogKey,
    ownerKey: raw.ownerKey,
    entryId: raw.entryId,
    directionId: raw.directionId as DirectionId,
    sectionId: raw.sectionId,
    sectionTitle: raw.sectionTitle,
    position: Math.floor(raw.position),
    total: Math.floor(raw.total),
    scrollTop: Math.round(raw.scrollTop),
    updatedAt: Math.round(raw.updatedAt)
  }
}

/**
 * 去重并按更新时间裁剪：同一 ownerKey + catalogKey 只保留最新一条。
 */
function dedupeReadingRecords(records: ReadingProgress[]): ReadingProgress[] {
  const byKey = new Map<string, ReadingProgress>()
  for (const record of records) {
    const key = readingRecordKey(record.ownerKey, record.catalogKey)
    const existing = byKey.get(key)
    if (!existing || record.updatedAt >= existing.updatedAt) byKey.set(key, record)
  }
  return [...byKey.values()]
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, MAX_READING_RECORDS)
}

/**
 * 创建空用户态（首次使用或旧版本存储不可用时）。
 * 1.1.0 起必须带 dailyReads；1.2.0 起必须带 titleSnapshots；
 * readingRecords 仍兼容升级前缺失该字段的存量数据。
 */
function emptyUserState(): UserKnowledgeState {
  return {
    schemaVersion: USER_STATE_SCHEMA_VERSION,
    favorites: [],
    titleSnapshots: {},
    history: [],
    readingRecords: [],
    dailyReads: {},
    historyClearedAt: 0,
    updatedAt: Date.now()
  }
}

/**
 * 归一化标题快照：只接受「标题非空 + 方向合法」的快照，坏数据丢弃。
 *
 * 快照是收藏的自愈依据，宁可少存也不能存错：错标题会把收藏指向别的条目。
 * @param raw - 未知来源的快照集合
 * @returns 合法快照字典
 */
function normalizeTitleSnapshots(raw: unknown): Record<string, FavoriteSnapshot> {
  if (!isRecord(raw)) return {}
  const result: Record<string, FavoriteSnapshot> = {}
  for (const [entryId, value] of Object.entries(raw)) {
    if (!entryId || !isRecord(value)) continue
    const title = typeof value.title === 'string' ? value.title.trim() : ''
    if (!title) continue
    const directionId = DIRECTION_IDS.includes(value.directionId as DirectionId)
      ? (value.directionId as DirectionId)
      : undefined
    result[entryId] = directionId ? { title, directionId } : { title }
  }
  return result
}

/**
 * 读取并归一化本地用户态；异常一律回退空态，避免坏数据阻断页面。
 */
export function loadUserKnowledgeState(): UserKnowledgeState {
  try {
    const raw = Taro.getStorageSync(STORAGE_KNOWLEDGE_STATE) as unknown
    // 目录版本与用户态版本各自独立：1.0.0/1.1.0/1.2.0 均可加载，避免升级后旧数据被整块丢弃。
    if (
      !isRecord(raw) ||
      !USER_STATE_ACCEPTED_VERSIONS.includes(raw.schemaVersion as (typeof USER_STATE_ACCEPTED_VERSIONS)[number])
    ) return emptyUserState()
    const favorites = Array.isArray(raw.favorites)
      ? raw.favorites.filter((id): id is string => typeof id === 'string').slice(0, MAX_FAVORITES)
      : []
    // 快照只保留仍在收藏集合里的条目，避免历史残留无限增长。
    const allSnapshots = normalizeTitleSnapshots(raw.titleSnapshots)
    const titleSnapshots: Record<string, FavoriteSnapshot> = {}
    for (const entryId of new Set(favorites)) {
      const snapshot = allSnapshots[entryId]
      if (snapshot) titleSnapshots[entryId] = snapshot
    }
    const history = Array.isArray(raw.history)
      ? raw.history
          .filter((item): item is { entryId: string; readAt: number } =>
            isRecord(item) && typeof item.entryId === 'string' && typeof item.readAt === 'number'
          )
          .slice(0, MAX_HISTORY)
      : []
    const readingRecords = Array.isArray(raw.readingRecords)
      ? dedupeReadingRecords(
          raw.readingRecords
            .map(normalizeReadingProgress)
            .filter((item): item is ReadingProgress => item !== null)
        )
      : []
    // 迁移只做一次：旧版从 history 回填，新版直接读存储值，避免每次加载重复累计。
    const dailyReads = raw.schemaVersion === CATALOG_SCHEMA_VERSION
      ? migrateDailyReadsFromHistory(history)
      : normalizeDailyReads(raw.dailyReads)
    return {
      schemaVersion: USER_STATE_SCHEMA_VERSION,
      favorites: [...new Set(favorites)],
      titleSnapshots,
      history,
      readingRecords,
      dailyReads,
      historyClearedAt: typeof raw.historyClearedAt === 'number' ? raw.historyClearedAt : 0,
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now()
    }
  } catch {
    return emptyUserState()
  }
}

/**
 * 持久化用户态，写入异常只记录 warn（用户态丢失可恢复，不阻断阅读）。
 */
export function saveUserKnowledgeState(state: UserKnowledgeState): UserKnowledgeState {
  const favorites = [...new Set(state.favorites)].slice(0, MAX_FAVORITES)
  // 快照只保留仍在收藏集合里的条目：取消收藏后不再留快照，避免存储无限增长。
  const titleSnapshots: Record<string, FavoriteSnapshot> = {}
  for (const entryId of favorites) {
    const snapshot = state.titleSnapshots?.[entryId]
    if (snapshot) titleSnapshots[entryId] = snapshot
  }
  const next: UserKnowledgeState = {
    ...state,
    favorites,
    titleSnapshots,
    history: state.history.slice(0, MAX_HISTORY),
    readingRecords: dedupeReadingRecords(state.readingRecords),
    dailyReads: normalizeDailyReads(state.dailyReads),
    historyClearedAt: typeof state.historyClearedAt === 'number' ? state.historyClearedAt : 0,
    updatedAt: Date.now()
  }
  try {
    Taro.setStorageSync(STORAGE_KNOWLEDGE_STATE, next)
  } catch (error) {
    console.warn('[knowledge] 用户态写入失败', error)
  }
  return next
}

/**
 * 切换收藏状态：已收藏则移除，未收藏则追加。
 *
 * 追加时同步写入标题快照：条目 ID 由内容派生，内容重新发布后 ID 会变化，
 * 只有快照能让旧收藏在 ID 漂移后被找回（见 utils/favorite-resolve.ts）。
 *
 * 取消收藏时按「同一条目的全部 ID」整组删除：ID 漂移后收藏里可能同时存在旧 ID
 * 与新 ID，只删新 ID 会让旧 ID 残留，下次打开又变回「已收藏」。
 * @param state - 当前用户态
 * @param entryId - 条目 ID
 * @param snapshot - 条目标题快照；缺省时只记录 ID（无法自愈，但不破坏原有行为）
 * @returns 切换后的用户态
 */
export function toggleFavorite(
  state: UserKnowledgeState,
  entryId: string,
  snapshot?: FavoriteSnapshot
): UserKnowledgeState {
  // 是否已收藏必须与 isFavorited 用同一套判定：按 ID 命中，或按快照/别名按标题命中。
  // 不能用 findFavoriteIdsForEntry 的返回值非空来判断——它未命中时返回 fallback [entryId]，
  // 会让「未收藏」也被判成「已收藏」，点收藏时走删除分支、favorites 不变，表现为点击无效。
  const target = snapshot
    ? ({
        id: entryId,
        categoryId: '',
        title: snapshot.title,
        summary: '',
        answer: '',
        tags: [],
        order: 1,
        minutes: 1,
        updatedAt: '',
        directionId: snapshot.directionId
      } as KnowledgeEntry)
    : null
  const favorited =
    state.favorites.includes(entryId) || (target ? isFavoriteEntry(state.favorites, state.titleSnapshots, target) : false)

  if (favorited) {
    // 已收藏：删除该条目在收藏里的全部 ID（含 ID 漂移前的旧 ID）。
    // 此时才求删除集合：既然已判定收藏，findFavoriteIdsForEntry 必然命中真实存在的 ID，
    // 不会落到 fallback；仅在无快照的旧数据下退回 [entryId]。
    const existingIds = target
      ? findFavoriteIdsForEntry(state.favorites, entryId, state.titleSnapshots, target)
      : [entryId]
    const removing = new Set(existingIds)
    const titleSnapshots = { ...state.titleSnapshots }
    for (const id of removing) delete titleSnapshots[id]
    return saveUserKnowledgeState({
      ...state,
      favorites: state.favorites.filter((id) => !removing.has(id)),
      titleSnapshots
    })
  }
  // 未收藏：追加并写入快照。
  return saveUserKnowledgeState({
    ...state,
    favorites: [...state.favorites, entryId],
    titleSnapshots: snapshot ? { ...state.titleSnapshots, [entryId]: snapshot } : state.titleSnapshots
  })
}

/**
 * 移除失效收藏：把目录里已不存在的收藏项清掉，并同步删除其快照。
 * @param state - 当前用户态
 * @param staleIds - 需要移除的 entryId 列表
 * @returns 清理后的用户态
 */
export function removeStaleFavorites(
  state: UserKnowledgeState,
  staleIds: string[]
): UserKnowledgeState {
  if (!staleIds.length) return state
  const removing = new Set(staleIds)
  const titleSnapshots = { ...state.titleSnapshots }
  for (const entryId of removing) delete titleSnapshots[entryId]
  return saveUserKnowledgeState({
    ...state,
    favorites: state.favorites.filter((id) => !removing.has(id)),
    titleSnapshots
  })
}

/**
 * 用当前目录回填收藏标题快照：把仍在目录里的收藏补上快照，供后续 ID 漂移自愈。
 *
 * 只补缺失的快照，不覆盖已有快照：已有快照记录的是用户收藏瞬间的标题，
 * 覆盖会丢失「同题不同版」的区分信息。
 * @param state - 当前用户态
 * @param catalog - 当前生效目录
 * @returns 回填后的用户态
 */
export function backfillFavoriteSnapshots(
  state: UserKnowledgeState,
  catalog: KnowledgeCatalog | null
): UserKnowledgeState {
  if (!catalog || !state.favorites.length) return state
  const byId = new Map(catalog.entries.map((entry) => [entry.id, entry]))
  const titleSnapshots = { ...state.titleSnapshots }
  let changed = false
  for (const entryId of state.favorites) {
    if (titleSnapshots[entryId]) continue
    const entry = byId.get(entryId)
    if (!entry) continue
    titleSnapshots[entryId] = buildFavoriteSnapshot(entry)
    changed = true
  }
  if (!changed) return state
  return saveUserKnowledgeState({ ...state, titleSnapshots })
}

/**
 * 把收藏的旧条目 ID 迁移到当前目录的 ID。
 *
 * 为什么需要迁移：条目 ID 由内容派生，源文件改名或内容重新发布会让全部 ID 变化。
 * 只在内存里「按标题找回」虽然能显示，但收藏里存的仍是旧 ID，
 * 一旦旧 ID 对应的标题再次改动就会再次失联。迁移把 ID 换成当前目录的正式 ID，
 * 从此稳定。
 *
 * 迁移只替换能唯一匹配上的条目；匹配不到或匹配到多条的一律保留原状，
 * 交给界面作为失效收藏提示用户处理，避免误删用户的收藏。
 * @param state - 当前用户态
 * @param catalog - 当前生效目录
 * @returns 迁移后的用户态
 */
export function migrateFavoriteIds(
  state: UserKnowledgeState,
  catalog: KnowledgeCatalog | null
): UserKnowledgeState {
  if (!catalog || !state.favorites.length) return state
  const resolved = resolveFavorites(catalog, state.favorites, state.titleSnapshots)
  if (!resolved.sourceIds.length) return state

  // 建立「旧 ID → 新条目」映射；只有条目 ID 真的变了才需要迁移。
  const nextFavorites: string[] = []
  const nextSnapshots: Record<string, FavoriteSnapshot> = { ...state.titleSnapshots }
  let changed = false
  resolved.entries.forEach((entry, index) => {
    const oldId = resolved.sourceIds[index]
    if (oldId === entry.id) {
      nextFavorites.push(oldId)
      return
    }
    nextFavorites.push(entry.id)
    nextSnapshots[entry.id] = buildFavoriteSnapshot(entry)
    delete nextSnapshots[oldId]
    changed = true
  })
  // 失效收藏原样保留，等界面提示用户清理。
  for (const item of resolved.stale) nextFavorites.push(item.entryId)

  if (!changed) return state
  return saveUserKnowledgeState({
    ...state,
    favorites: nextFavorites,
    titleSnapshots: nextSnapshots
  })
}

/**
 * 记录一次阅读：同一条目只保留最新时间，并按最近排序裁剪；
 * 同时在本地日期键上累加次数，供阅读日历判断哪天读过。
 */
export function recordRead(state: UserKnowledgeState, entryId: string): UserKnowledgeState {
  const now = Date.now()
  const history = [
    { entryId, readAt: now },
    ...state.history.filter((item) => item.entryId !== entryId)
  ].slice(0, MAX_HISTORY)
  const dayKey = localDateKey(now)
  const dailyReads = { ...state.dailyReads, [dayKey]: (state.dailyReads[dayKey] ?? 0) + 1 }
  return saveUserKnowledgeState({ ...state, history, dailyReads })
}

/**
 * 查询指定用户 + 题库的当前阅读记录；不存在返回 null。
 */
export function findReadingProgress(
  state: UserKnowledgeState,
  ownerKey: string,
  catalogKey: string
): ReadingProgress | null {
  return (
    state.readingRecords.find(
      (record) => record.ownerKey === ownerKey && record.catalogKey === catalogKey
    ) ?? null
  )
}

/**
 * 写入/覆盖当前阅读记录：时间戳由服务层统一生成，避免各调用方口径不一致。
 * @param progress - 除 ownerKey 之外的位置快照，ownerKey 由 hooks 注入
 */
export function upsertReadingProgress(
  state: UserKnowledgeState,
  progress: Omit<ReadingProgress, 'updatedAt'>
): UserKnowledgeState {
  const record: ReadingProgress = { ...progress, updatedAt: Date.now() }
  return saveUserKnowledgeState({
    ...state,
    readingRecords: dedupeReadingRecords([record, ...state.readingRecords])
  })
}

/**
 * 清除指定用户 + 题库的当前阅读记录，收藏与历史保持原样。
 */
export function clearReadingProgress(
  state: UserKnowledgeState,
  ownerKey: string,
  catalogKey: string
): UserKnowledgeState {
  return saveUserKnowledgeState({
    ...state,
    readingRecords: state.readingRecords.filter(
      (record) => !(record.ownerKey === ownerKey && record.catalogKey === catalogKey)
    )
  })
}

/** 清空全部阅读记录（用于「清空历史」），不影响 favorites */
export function clearAllReadingProgress(state: UserKnowledgeState): UserKnowledgeState {
  return saveUserKnowledgeState({ ...state, readingRecords: [] })
}

/**
 * 清空阅读历史、当前阅读记录与日历计数，保留收藏。
 * 为什么一起清：避免历史已空但首页仍提示恢复、日历仍有热度的悬空状态。
 */
export function clearHistory(state: UserKnowledgeState): UserKnowledgeState {
  // 写入 tombstone：跨设备同步时以清空时间为界，防止其它设备的旧记录复活
  return saveUserKnowledgeState({
    ...state,
    history: [],
    readingRecords: [],
    dailyReads: {},
    historyClearedAt: Date.now()
  })
}
