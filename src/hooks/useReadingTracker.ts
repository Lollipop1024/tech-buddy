/**
 * 详情页阅读位置追踪 Hook：把「读到哪里」稳定落到本地用户态。
 *
 * 保存时机：
 * 1) 条目加载完成 → 写入条目/方向/章节/章节内序号等元数据基线；
 * 2) 页面滚动 → 500ms 节流写入 scrollTop，避免频繁触发本地存储；
 * 3) 页面隐藏、卸载或组件清理 → 立即落盘尚未写入的滚动位置。
 *
 * 恢复：仅当路由带 resume 参数时，在正文渲染后滚到上次位置；
 * 「从头开始」会先清除记录再以 resume=0 进入，因此不会滚回旧位置。
 * 为什么独立成 Hook：详情页已有收藏/历史/章节进度逻辑，位置追踪涉及定时器与生命周期，
 * 单独收口可避免散落在页面中的重复写入。
 */
import Taro, { useDidHide, usePageScroll, useUnload } from '@tarojs/taro'
import { useCallback, useEffect, useRef } from 'react'
import { buildCatalogKey } from '@/services/knowledge'
import type { KnowledgeCatalog, KnowledgeEntry, ReadingProgress } from '@/types/knowledge'
import { useUserLibrary } from './useKnowledge'

/** 滚动写入节流间隔（ms）：兼顾连续阅读体验与本地存储写入频率 */
const SCROLL_SAVE_THROTTLE_MS = 500
/** 恢复滚动的延迟（ms）：等正文渲染完成再滚，避免目标高度尚未生成 */
const RESTORE_SCROLL_DELAY_MS = 80

/** 由 Hook 补全 ownerKey / updatedAt 之后交给服务层的快照草稿 */
type ProgressDraft = Omit<ReadingProgress, 'ownerKey' | 'updatedAt'>

interface ReadingTrackerOptions {
  /** 生效目录；加载完成前为 null，不写记录 */
  catalog: KnowledgeCatalog | null
  /** 当前条目；加载完成前为 null */
  entry: KnowledgeEntry | null
  /** 章节标题，优先取目录中的 section.title */
  sectionTitle: string
  /** 条目在章节内的序号，从 1 开始 */
  position: number
  /** 章节条目总数 */
  total: number
  /** 本次进入需要恢复的滚动位置；0 表示从头阅读 */
  restoreScrollTop: number
}

/**
 * 启动当前条目的阅读位置追踪。
 * @param options.catalog - 生效目录，用于生成题库标识
 * @param options.entry - 当前条目，未加载时不产生写入
 * @param options.sectionTitle - 章节展示名快照
 * @param options.position - 章节内序号，无法定位时为 0
 * @param options.total - 章节条目总数，无法定位时为 0
 * @param options.restoreScrollTop - 需要恢复的滚动位置，0 表示不恢复
 */
export function useReadingTracker({
  catalog,
  entry,
  sectionTitle,
  position,
  total,
  restoreScrollTop
}: ReadingTrackerOptions): void {
  const { saveProgress } = useUserLibrary()
  /** 当前条目的元数据基线，不含滚动位置 */
  const baseRef = useRef<ProgressDraft | null>(null)
  /** 最新滚动位置，节流定时器回调从这里取值 */
  const scrollTopRef = useRef(0)
  /** 节流定时器句柄；非 null 表示已有待写入任务 */
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** 本次进入是否已执行过滚动恢复，避免重复触发 */
  const restoredRef = useRef(false)

  /** 立即把基线 + 最新滚动位置写入本地用户态，并取消待执行的节流任务 */
  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const base = baseRef.current
    if (!base) return
    saveProgress({ ...base, scrollTop: scrollTopRef.current })
  }, [saveProgress])

  // 只依赖原始值而非 entry 对象：useEntry 在正文到达后会替换对象引用，
  // 若把对象放进依赖会在同一次阅读中重复写入基线。
  const entryId = entry?.id ?? ''
  const directionId = entry?.directionId
  const entrySectionId = entry?.sectionId ?? entry?.categoryId ?? ''
  const entrySectionTitle = entry?.sectionTitle ?? ''

  useEffect(() => {
    restoredRef.current = false
    if (!catalog || !directionId || !entryId) return
    // 恢复进入时先把记录位置当作当前位置，后续真实滚动事件会覆盖它。
    scrollTopRef.current = restoreScrollTop > 0 ? restoreScrollTop : 0
    baseRef.current = {
      catalogKey: buildCatalogKey(catalog),
      entryId,
      directionId,
      sectionId: entrySectionId,
      sectionTitle: sectionTitle || entrySectionTitle,
      position,
      total,
      scrollTop: scrollTopRef.current
    }
    flush()
  }, [
    catalog,
    entryId,
    directionId,
    entrySectionId,
    entrySectionTitle,
    sectionTitle,
    position,
    total,
    restoreScrollTop,
    flush
  ])

  useEffect(() => {
    if (!entryId || restoreScrollTop <= 0 || restoredRef.current) return
    restoredRef.current = true
    const timer = setTimeout(() => {
      void Taro.pageScrollTo({ scrollTop: restoreScrollTop, duration: 0 })
    }, RESTORE_SCROLL_DELAY_MS)
    return () => clearTimeout(timer)
  }, [entryId, restoreScrollTop])

  usePageScroll(({ scrollTop }) => {
    scrollTopRef.current = scrollTop
    if (!baseRef.current || timerRef.current !== null) return
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      flush()
    }, SCROLL_SAVE_THROTTLE_MS)
  })

  // 切后台、页面销毁与组件卸载时都可能来不及触发节流回调，此处强制落盘。
  useDidHide(flush)
  useUnload(flush)
  useEffect(() => () => flush(), [flush])
}
