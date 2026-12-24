/**
 * 知识库 Hooks：页面唯一数据入口。
 *
 * 目录是只读服务端数据，模块级缓存一次加载，所有 hook 实例共享；
 * 收藏与阅读历史是可写本地用户态，共享外部存储 + 订阅广播，
 * 避免同页多个 hook 持有不同副本（docs/tech-buddy-plan.md §4）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  backfillFavoriteSnapshots,
  buildCategoryViews,
  buildDirectionViews,
  buildSectionViews,
  clearAnswersCache,
  clearReadingProgress,
  findDirection,
  findEntry,
  findSection,
  getCatalogStats,
  getCategoryEntries,
  getDirectionEntries,
  getNeighborEntries,
  getSectionEntries,
  loadCatalog,
  loadEntryAnswer,
  loadUserKnowledgeState,
  LOCAL_OWNER_KEY,
  migrateFavoriteIds,
  recordRead,
  removeStaleFavorites,
  saveUserKnowledgeState,
  searchEntries,
  toggleFavorite,
  upsertReadingProgress,
  clearHistory
} from '@/services/knowledge'
import type { CatalogResult } from '@/services/knowledge'
import { useUserStore } from '@/store/user'
import { isFavoriteEntry, resolveFavorites } from '@/utils/favorite-resolve'
import type {
  CatalogLoadInfo,
  CatalogStats,
  CategoryView,
  DirectionId,
  DirectionView,
  FavoriteSnapshot,
  KnowledgeEntry,
  ReadingProgress,
  SectionView,
  SortMode,
  UserKnowledgeState
} from '@/types/knowledge'

/** 模块级目录缓存：页面切换不重复拉取云端 */
let catalogPromise: Promise<CatalogResult> | null = null
/** 已兑现的目录结果：供新页面首帧同步读取，消除切 tab 时的骨架屏闪烁 */
let cachedCatalogResult: CatalogResult | null = null

function getCatalogPromise(force = false): Promise<CatalogResult> {
  if (!catalogPromise || force) {
    catalogPromise = loadCatalog().then((next) => {
      cachedCatalogResult = next
      return next
    })
  }
  return catalogPromise
}

/**
 * 清空目录缓存：管理台发布/清空云端数据后调用。
 * 不清空会导致用户端各页面继续使用进程内旧缓存——典型症状是云端已更新，
 * 但小程序仍显示发布前的目录（或清空后回退的种子），直到彻底重启进程。
 */
export function invalidateCatalogCache(): void {
  catalogPromise = null
  cachedCatalogResult = null
  clearAnswersCache()
}

/**
 * 生效目录与加载诊断；页面据此展示「云端 / 本地示例」提示。
 * 已加载过目录时首帧同步给出结果，避免页面重建瞬间从骨架屏闪到内容。
 */
export function useCatalog() {
  const [result, setResult] = useState<CatalogResult | null>(cachedCatalogResult)
  const [isLoading, setIsLoading] = useState(cachedCatalogResult === null)
  const [error, setError] = useState<Error | null>(null)

  const refresh = useCallback(() => {
    setIsLoading(true)
    setError(null)
    // 目录刷新后正文缓存可能过期，一并清空避免展示旧版本正文。
    clearAnswersCache()
    getCatalogPromise(true)
      .then((next) => setResult(next))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason : new Error('目录加载失败')))
      .finally(() => setIsLoading(false))
  }, [])

  useEffect(() => {
    let active = true
    getCatalogPromise()
      .then((next) => {
        if (active) setResult(next)
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason : new Error('目录加载失败'))
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const catalog = result?.catalog ?? null
  const info: CatalogLoadInfo = result?.info ?? { source: 'local', warning: null }
  const stats = useMemo<CatalogStats | null>(() => (catalog ? getCatalogStats(catalog) : null), [catalog])
  return { catalog, info, stats, isLoading, error, refresh }
}

/**
 * 首页/专题页共用的分类视图与派生统计。
 */
export function useCategoryViews() {
  const { catalog, info, stats, isLoading, error, refresh } = useCatalog()
  const views = useMemo<CategoryView[]>(() => (catalog ? buildCategoryViews(catalog) : []), [catalog])
  return { catalog, views, info, stats, isLoading, error, refresh }
}

/**
 * 单个专题的条目列表。
 * @param categoryId - 分类 ID，为空时返回空数组
 * @param sort - 按序号或按更新时间
 */
export function useCategoryEntries(categoryId: string, sort: SortMode = 'order') {
  const { catalog, isLoading, error } = useCatalog()
  const entries = useMemo<KnowledgeEntry[]>(
    () => (catalog && categoryId ? getCategoryEntries(catalog, categoryId, sort) : []),
    [catalog, categoryId, sort]
  )
  const category = useMemo(
    () => catalog?.categories.find((item) => item.id === categoryId) ?? null,
    [catalog, categoryId]
  )
  return { category, entries, isLoading, error }
}

/**
 * 首页/专题页的四方向视图；数据来自目录的 directions + sections。
 */
export function useDirectionViews() {
  const { catalog, info, stats, isLoading, error, refresh } = useCatalog()
  const views = useMemo<DirectionView[]>(() => (catalog ? buildDirectionViews(catalog) : []), [catalog])
  return { catalog, views, info, stats, isLoading, error, refresh }
}

/**
 * 专题页的章节视图；可按方向筛选。
 * @param directionId - 方向 ID，为空表示全部方向
 */
export function useSectionViews(directionId = '') {
  const { catalog, isLoading, error } = useCatalog()
  const views = useMemo<SectionView[]>(
    () => (catalog ? buildSectionViews(catalog, directionId) : []),
    [catalog, directionId]
  )
  return { catalog, views, isLoading, error }
}

/**
 * 单个方向下的条目；用于方向筛选后的列表。
 * @param directionId - 方向 ID
 * @param sort - 按序号或按更新时间
 */
export function useDirectionEntries(directionId: DirectionId | '', sort: SortMode = 'order') {
  const { catalog, isLoading, error } = useCatalog()
  const direction = useMemo(
    () => (catalog && directionId ? findDirection(catalog, directionId) : null),
    [catalog, directionId]
  )
  const entries = useMemo<KnowledgeEntry[]>(() => {
    if (!catalog || !directionId) return []
    const found = getDirectionEntries(catalog, directionId)
    return sort === 'updated'
      ? found.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.order - b.order)
      : found.sort((a, b) => a.order - b.order)
  }, [catalog, directionId, sort])
  return { direction, entries, isLoading, error }
}

/**
 * 章节详情：章节元信息、所属方向与条目列表。
 * @param sectionId - 章节 ID（与 categoryId 一致）
 * @param sort - 按序号或按更新时间
 */
export function useSectionEntries(sectionId: string, sort: SortMode = 'order') {
  const { catalog, isLoading, error } = useCatalog()
  const section = useMemo(() => (catalog ? findSection(catalog, sectionId) : null), [catalog, sectionId])
  const direction = useMemo(
    () => (catalog && section ? findDirection(catalog, section.directionId) : null),
    [catalog, section]
  )
  const entries = useMemo<KnowledgeEntry[]>(
    () => (catalog && sectionId ? getSectionEntries(catalog, sectionId, sort) : []),
    [catalog, sectionId, sort]
  )
  return { section, direction, entries, isLoading, error }
}

/**
 * 单个条目详情与同分类的上一篇/下一篇。
 *
 * 云端骨架不含正文：正文按方向分片存储，进入详情页时按条目精确拉取并填充。
 * 正文未就绪前 answer 为空串，页面据此展示加载态。
 *
 * 为什么按条而非按方向：分片文档已超 callFunction 1MB 返回上限（backend 1.74MB），
 * 整片返回在真机必然失败；按条返回（最大 81KB）让响应体积与内容总量解耦。
 *
 * 性能：详情页旧链路必须等目录返回才知道 directionId，导致「目录 → 正文」串行两次云调用。
 * 列表跳转时已把方向作为 hint 传入，正文请求可与目录请求并行；目录返回后以真实方向为准，
 * 若 hint 有误会用正确方向重新加载，因此 hint 只加速不会改变最终结果。
 * @param entryId - 条目 ID
 * @param hintedDirectionId - 列表跳转时透传的方向，缺省时按原逻辑从目录推导
 */
export function useEntry(entryId: string, hintedDirectionId?: DirectionId) {
  const { catalog, isLoading, error } = useCatalog()
  const entry = useMemo<KnowledgeEntry | null>(
    () => (catalog ? findEntry(catalog, entryId) : null),
    [catalog, entryId]
  )
  const [answer, setAnswer] = useState('')
  /** 正文分片携带的构建期产物：骨架可能不含或版本较旧，需与正文一起合并 */
  const [answerArtifacts, setAnswerArtifacts] = useState<{
    blocks?: KnowledgeEntry['blocks']
    diagrams?: KnowledgeEntry['diagrams']
    highlightedBlocks?: KnowledgeEntry['highlightedBlocks']
  }>({})
  const [isAnswerLoading, setIsAnswerLoading] = useState(false)
  /**
   * 正文错误态：'network' 云调用失败（可重试）、'missing' 分片未发布或条目不存在、null 正常。
   * 与目录 error 分开：目录回退本地种子后，单条正文仍可能云端未发布，页面需分别提示。
   */
  const [answerError, setAnswerError] = useState<'network' | 'missing' | null>(null)

  // 骨架条目已带正文（本地种子 / 旧版整包）时直接使用，无需再拉取。
  const inlineAnswer = entry?.answer ?? ''
  // 目录就绪后以条目真实方向为准；目录未返回时用路由透传的 hint 提前并行拉正文。
  // hint 只影响请求时机，不影响最终内容：目录返回后真实方向不同会触发本 effect 重跑。
  const directionId = entry?.directionId ?? hintedDirectionId

  useEffect(() => {
    if (inlineAnswer) {
      // 骨架自带正文（本地种子 / 旧版整包）：产物也已在骨架条目上，无需分片覆盖
      setAnswer(inlineAnswer)
      setAnswerArtifacts({})
      setAnswerError(null)
      setIsAnswerLoading(false)
      return
    }
    // 目录未返回且无方向 hint：此时无法定位正文分片，等待目录就绪即可。
    if (!directionId) {
      setAnswer('')
      setAnswerArtifacts({})
      setAnswerError(null)
      setIsAnswerLoading(false)
      return
    }
    let active = true
    setIsAnswerLoading(true)
    setAnswerError(null)
    loadEntryAnswer(directionId, entryId)
      .then((payload) => {
        if (!active) return
        // 未找到：分片未发布或该条目不存在，与网络失败区分，提示用户内容暂不可用。
        if (!payload) {
          setAnswer('')
          setAnswerArtifacts({})
          setAnswerError('missing')
          return
        }
        setAnswer(payload.answer ?? '')
        // 分片是正文的权威来源：其产物优先于骨架，消除「骨架与分片版本不同步
        // 导致后面代码块高亮失效」的隐患，与管理端 fillAnswers 口径一致。
        setAnswerArtifacts({
          blocks: payload.blocks,
          diagrams: payload.diagrams,
          highlightedBlocks: payload.highlightedBlocks
        })
        setAnswerError(null)
      })
      .catch((reason: unknown) => {
        if (!active) return
        // 云函数正文读取失败必须留痕：此前静默吞错导致真机 -501000 排查困难。
        console.error('[entry] 正文加载失败', { directionId, entryId, reason })
        setAnswer('')
        setAnswerArtifacts({})
        setAnswerError('network')
      })
      .finally(() => {
        if (active) setIsAnswerLoading(false)
      })
    return () => {
      active = false
    }
  }, [entryId, inlineAnswer, directionId])

  const mergedEntry = useMemo<KnowledgeEntry | null>(
    () =>
      entry
        ? {
            ...entry,
            answer,
            // 分片内容块存在时覆盖骨架值；旧数据无 blocks 时保持扁平 answer 渲染路径。
            blocks: answerArtifacts.blocks ?? entry.blocks,
            // 分片产物存在时覆盖骨架值，确保正文与配套高亮/图表来自同一版本
            diagrams: answerArtifacts.diagrams ?? entry.diagrams,
            highlightedBlocks: answerArtifacts.highlightedBlocks ?? entry.highlightedBlocks
          }
        : null,
    [entry, answer, answerArtifacts]
  )
  const neighbors = useMemo(
    () =>
      catalog && entry
        ? getNeighborEntries(catalog, entry)
        : { previous: null, next: null, position: 0, total: 0 },
    [catalog, entry]
  )
  return { entry: mergedEntry, neighbors, isLoading, isAnswerLoading, error, answerError }
}

/**
 * 关键词检索；categoryId / directionId 为空表示不按该维度过滤。
 */
export function useSearchEntries(keyword: string, categoryId = '', directionId = '') {
  const { catalog, isLoading } = useCatalog()
  const results = useMemo<KnowledgeEntry[]>(
    () => (catalog ? searchEntries(catalog, keyword, categoryId, directionId) : []),
    [catalog, keyword, categoryId, directionId]
  )
  return { results, isLoading }
}

/**
 * 阅读进度：按方向统计已读 / 总数，供「我的」页进度条使用。
 * 同一条目阅读多次只计一次，已下架条目不计入分母。
 */
export function useReadingProgress() {
  const { catalog, isLoading } = useCatalog()
  const { history } = useUserLibrary()
  const progress = useMemo(() => {
    const readIds = new Set(history.map((item) => item.entryId))
    const total = catalog?.entries.length ?? 0
    const readTotal = catalog ? catalog.entries.filter((entry) => readIds.has(entry.id)).length : 0
    const byDirection = (catalog?.directions ?? []).map((direction) => {
      const entries = catalog?.entries.filter((entry) => entry.directionId === direction.id) ?? []
      const read = entries.filter((entry) => readIds.has(entry.id)).length
      return { directionId: direction.id, name: direction.name, read, total: entries.length }
    })
    return { total, readTotal, byDirection }
  }, [catalog, history])
  return { progress, isLoading }
}

// ---- 本地用户态：收藏与阅读历史 ----
let sharedUserState: UserKnowledgeState | null = null
const listeners = new Set<(next: UserKnowledgeState) => void>()

function getSharedState(): UserKnowledgeState {
  if (!sharedUserState) sharedUserState = loadUserKnowledgeState()
  return sharedUserState
}

/**
 * 写入共享用户态并广播；默认把同步元数据标记为 dirty。
 * 用户操作（收藏 / 阅读 / 进度 / 清空）都经此函数，保证下次同步能上传完整快照。
 *
 * 状态未变化时直接返回：不广播也不标 dirty。
 * 为什么需要：目录就绪后的快照回填与 ID 迁移是幂等的，多数时候并不改变状态；
 * 无条件标脏会让每次打开目录都产生一次「待上传」，白白触发云端同步。
 * @param updater - 状态转换函数
 * @param markSyncDirty - 是否为本地新增变更；同步成功后回写云端合并态时传 false，
 *   避免把刚同步完的状态再次标脏导致永远清不掉 dirty
 */
function updateSharedState(
  updater: (current: UserKnowledgeState) => UserKnowledgeState,
  markSyncDirty = true
): void {
  const current = getSharedState()
  const next = updater(current)
  // 幂等转换返回同一引用，说明状态未变：跳过广播与标脏。
  if (next === current) return
  sharedUserState = next
  if (markSyncDirty) markSyncDirtyFlag()
  for (const listener of listeners) listener(next)
}

/** 标记同步元数据有未上传变更（延迟引入避免循环依赖） */
let markSyncDirtyFlag: () => void = () => {}
/** 由同步模块注入 dirty 标记实现；未注入时为空操作，保证 hooks 可独立使用 */
export function setSyncDirtyMarker(marker: () => void): void {
  markSyncDirtyFlag = marker
}

/**
 * 用云端合并态覆盖本机共享状态（不标 dirty）。
 * 同步完成后由 services/sync.ts 调用，保证页面订阅者立即拿到云端合并结果。
 */
export function applyRemoteState(next: UserKnowledgeState): void {
  updateSharedState(() => saveUserKnowledgeState(next), false)
}

/**
 * 收藏、阅读历史与当前阅读记录读写；所有实例订阅同一份状态。
 * ownerKey 决定记录的用户作用域：登录后取 openid，未登录统一为 local。
 *
 * 收藏口径：对外暴露的是「解析后的收藏条目」而不是裸 ID 列表。
 * 条目 ID 由内容派生，内容重新发布后 ID 会变化，只按 ID 过滤会让计数有数而列表为空；
 * 解析层按 ID + 标题快照回退，计数与展示因此始终一致（见 utils/favorite-resolve.ts）。
 */
export function useUserLibrary() {
  const [state, setStateInternal] = useState<UserKnowledgeState>(getSharedState)
  const { catalog } = useCatalog()
  const openid = useUserStore((storeState) => storeState.openid)
  const ownerKey = openid ?? LOCAL_OWNER_KEY

  useEffect(() => {
    const listener = (next: UserKnowledgeState) => setStateInternal(next)
    listeners.add(listener)
    setStateInternal(getSharedState())
    return () => {
      listeners.delete(listener)
    }
  }, [])

  /**
   * 目录就绪后回填收藏快照并迁移旧条目 ID。
   *
   * 为什么需要：1.1.0 及更早的用户态没有快照，条目 ID 一旦漂移就再也找不回条目。
   * 回填让存量用户立即获得自愈能力；迁移把旧 ID 换成当前目录的正式 ID，
   * 从此稳定。快照只补缺失项，不覆盖已有快照；迁移不标脏（ID 迁移不代表内容变更，
   * 但确实改变了用户态，交给同步标记处理）。
   */
  useEffect(() => {
    if (!catalog) return
    updateSharedState((current) => migrateFavoriteIds(backfillFavoriteSnapshots(current, catalog), catalog))
  }, [catalog])

  /**
   * 解析后的收藏：命中的条目 + 失效的收藏。
   * 失效收藏是「当前目录里确实找不到」的项，需要界面提示并允许用户清理。
   */
  const resolvedFavorites = useMemo(
    () => resolveFavorites(catalog, state.favorites, state.titleSnapshots),
    [catalog, state.favorites, state.titleSnapshots]
  )

  const toggle = useCallback((entryId: string, snapshot?: FavoriteSnapshot) => {
    updateSharedState((current) => toggleFavorite(current, entryId, snapshot))
  }, [])

  const markRead = useCallback((entryId: string) => {
    updateSharedState((current) => recordRead(current, entryId))
  }, [])

  /** 写入/覆盖当前阅读记录；updatedAt 由服务层统一生成 */
  const saveProgress = useCallback(
    (progress: Omit<ReadingProgress, 'ownerKey' | 'updatedAt'>) => {
      updateSharedState((current) => upsertReadingProgress(current, { ...progress, ownerKey }))
    },
    [ownerKey]
  )

  /** 只清除当前题库的阅读记录，收藏与历史不受影响 */
  const clearProgress = useCallback(
    (catalogKey: string) => {
      updateSharedState((current) => clearReadingProgress(current, ownerKey, catalogKey))
    },
    [ownerKey]
  )

  const clearReadHistory = useCallback(() => {
    updateSharedState((current) => clearHistory(current))
  }, [])

  /** 清理失效收藏：把目录里已不存在的收藏项移除，避免计数虚高 */
  const clearStaleFavorites = useCallback((staleIds?: string[]) => {
    const ids = staleIds ?? resolvedFavorites.stale.map((item) => item.entryId)
    if (!ids.length) return
    updateSharedState((current) => removeStaleFavorites(current, ids))
  }, [resolvedFavorites.stale])

  /** 用云端合并态覆盖本机（同步专用）：不标 dirty，否则刚同步完又变待上传 */
  const replaceState = useCallback((next: UserKnowledgeState) => {
    applyRemoteState(next)
  }, [])

  /**
   * 判断条目是否已收藏：口径与收藏页计数一致（ID 命中或快照命中）。
   * 避免详情页显示「收藏」而收藏页列着它这类自相矛盾的状态。
   */
  const isFavorited = useCallback(
    (entryId: string, entry?: KnowledgeEntry) => {
      if (state.favorites.includes(entryId)) return true
      if (!entry) return false
      return isFavoriteEntry(state.favorites, state.titleSnapshots, entry)
    },
    [state.favorites, state.titleSnapshots]
  )

  return {
    state,
    ownerKey,
    favorites: state.favorites,
    /** 解析后的收藏条目（可直接渲染），与收藏页计数同源 */
    favoriteEntries: resolvedFavorites.entries,
    /** 失效收藏：当前目录里找不到对应条目 */
    staleFavorites: resolvedFavorites.stale,
    /** 失效收藏中按标题找回的数量 */
    recoveredFavoriteCount: resolvedFavorites.recoveredCount,
    history: state.history,
    readingRecords: state.readingRecords,
    toggle,
    isFavorited,
    markRead,
    saveProgress,
    clearProgress,
    clearReadHistory,
    clearStaleFavorites,
    replaceState
  }
}
