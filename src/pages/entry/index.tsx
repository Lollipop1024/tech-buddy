import { Text, View } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { useEffect, useMemo, useState } from 'react'
import ThemeIcon from '@/components/design/ThemeIcon'
import AppShell from '@/components/layout/AppShell'
import AnswerContent from '@/components/knowledge/AnswerContent'
import EntryFeedbackDialog from '@/components/knowledge/EntryFeedbackDialog'
import { Skeleton } from '@/components/ui'
import { useCatalog, useEntry, useUserLibrary } from '@/hooks/useKnowledge'
import { useReadingTracker } from '@/hooks/useReadingTracker'
import { asDirectionId, displayTags, displayTitle, findDirection, findSection } from '@/services/knowledge'
import { TAB_ROUTES, goCategory, goEntry } from '@/router'
import { entrySourceInfo } from '@/utils/entry-source'
import { buildFavoriteSnapshot } from '@/utils/favorite-resolve'
import { resolveOriginTab } from '@/utils/origin-tab'
import styles from './index.module.scss'

/** 知识点详情：方向/章节定位 + 原文正文 + 同章节内导航 */
export default function EntryPage() {
  const router = useRouter()
  const entryId = typeof router.params.id === 'string' ? router.params.id : ''
  // 从页面栈推断进入详情页前所在的 tab 并高亮，让用户明确当前归属；
  // 纯净栈（直达/冷启动）无来源 tab 时返回 null，保持无高亮回退。
  const originTab = useMemo(
    () => resolveOriginTab(Taro.getCurrentPages(), TAB_ROUTES),
    []
  )
  // 列表跳转时透传的方向 hint：让正文分片请求与目录请求并行，而非等目录返回后再发起。
  // 外部参数必须经守卫收窄，非法值退回 undefined 由 useEntry 从目录推导。
  const hintedDirectionId = asDirectionId(router.params.direction)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  // 仅「继续上次阅读」会带 resume；非法值按 0 处理，避免异常滚动位置。
  const rawResume = Number(router.params.resume)
  const restoreScrollTop = Number.isFinite(rawResume) && rawResume > 0 ? rawResume : 0
  const { entry, neighbors, isLoading, isAnswerLoading, answerError } = useEntry(entryId, hintedDirectionId)
  const { catalog } = useCatalog()
  const { toggle, isFavorited, markRead, history } = useUserLibrary()

  // 阅读历史只记录一次：依赖用解析后的 entry.id 字符串而非 entry 对象。
  // entry 是正文合并后的新对象，正文到达时引用会变；若依赖 entry 会重复写入历史。
  // 同时保留「条目必须存在」的守卫，避免为不存在的 ID 写入阅读记录。
  const resolvedEntryId = entry?.id ?? ''
  useEffect(() => {
    if (resolvedEntryId) markRead(resolvedEntryId)
  }, [resolvedEntryId, markRead])

  const direction = useMemo(
    () => (catalog && entry?.directionId ? findDirection(catalog, entry.directionId) : null),
    [catalog, entry]
  )
  const section = useMemo(
    () => (catalog && entry?.sectionId ? findSection(catalog, entry.sectionId) : null),
    [catalog, entry]
  )
  /** 桌面端侧边轨道：同章节条目，便于连续阅读 */
  const siblings = useMemo(
    () => (catalog && entry ? catalog.entries.filter((item) => item.categoryId === entry.categoryId) : []),
    [catalog, entry]
  )
  /** 本章节阅读进度：已读条目去重计数 */
  const sectionRead = useMemo(() => {
    const readIds = new Set(history.map((item) => item.entryId))
    return siblings.filter((item) => readIds.has(item.id)).length
  }, [history, siblings])
  /** 条目来源：清洗为可读来源名，旧数据缺 source 时按章节兜底 */
  const entrySource = useMemo(() => entrySourceInfo(entry), [entry])

  // 位置追踪必须在条件返回之前调用，保证 Hook 调用顺序稳定。
  useReadingTracker({
    catalog,
    entry,
    sectionTitle: section?.title ?? '',
    position: neighbors.position,
    total: neighbors.total,
    restoreScrollTop
  })

  if (!isLoading && !entry) {
    return (
      <AppShell active={originTab} showBack>
        <View className={styles.missing}>
          <Text>内容不存在或已被移除</Text>
          <Text className={styles.link} onClick={() => Taro.navigateBack()}>返回上一页</Text>
        </View>
      </AppShell>
    )
  }

  const favorited = entry ? isFavorited(entry.id, entry) : false
  const previous = neighbors.previous
  const next = neighbors.next
  /** 章节内位置与总数，用于导航上方的「第 N / M 篇」指示 */
  const neighborPosition = neighbors.position
  const neighborTotal = neighbors.total
  const tags = entry ? displayTags(entry) : []

  return (
    <AppShell active={originTab} showBack>
      {entry ? (
        <View className={styles.page}>
          <View className={styles.crumb}>
            <Text className={styles.crumbLink} onClick={() => direction && section && goCategory(section.id)}>
              {direction?.name ?? '专题'} / {section?.title ?? '章节'}
            </Text>
          </View>

          <View className={styles.layout}>
            <View className={styles.content}>
              <View className={styles.card}>
                {/* 题号徽标：明确当前题是本章第几题，与阅读进度分开呈现，避免混淆 */}
                {neighborPosition > 0 && neighborTotal > 0 ? (
                  <Text className={styles.entryIndex}>本章第 {neighborPosition} 题 / 共 {neighborTotal} 题</Text>
                ) : null}
                {/* 标题独占整行：长题目不再被右侧按钮挤压换行；操作按钮移至元信息下方单独一行 */}
                <Text className={styles.title}>{displayTitle(entry.title)}</Text>
                <View className={styles.meta}>
                  <Text>约 {entry.minutes} 分钟</Text>
                  {section?.timeBudget ? <Text>章节建议 {section.timeBudget}</Text> : null}
                  <Text>更新 {entry.updatedAt || '—'}</Text>
                  {/* 来源统一走清洗后的可读名，与首页「今日推荐」保持一致 */}
                  {entrySource ? <Text>来源 {entrySource.label}</Text> : null}
                </View>
                <View className={styles.titleActions}>
                  {/* 题目级反馈入口：自动携带题目 ID 与标题，用户无需复述上下文 */}
                  <View className={styles.feedback} onClick={() => setFeedbackOpen(true)}>
                    <ThemeIcon name='circlehelp' state='active' size='sm' />
                    <Text>反馈</Text>
                  </View>
                  <View
                    className={`${styles.favorite}${favorited ? ` ${styles.favoriteOn}` : ''}`}
                    onClick={() => toggle(entry.id, buildFavoriteSnapshot(entry))}
                  >
                    <ThemeIcon name='bookmark' state={favorited ? 'active' : 'inactive'} size='sm' />
                    <Text>{favorited ? '已收藏' : '收藏'}</Text>
                  </View>
                </View>
                {siblings.length > 0 ? (
                  <View className={styles.progressLine}>
                    <View className={styles.progressTrack}>
                      <View
                        className={styles.progressFill}
                        style={{ width: `${Math.min(100, Math.round((sectionRead / siblings.length) * 100))}%` }}
                      />
                    </View>
                    <Text className={styles.progressText}>本章节已读 {sectionRead}/{siblings.length}</Text>
                  </View>
                ) : null}
                {tags.length > 0 ? (
                  <View className={styles.tags}>
                    {tags.map((tag) => <Text key={tag} className={styles.tag}>{tag}</Text>)}
                  </View>
                ) : null}
              </View>

              <View className={styles.answerCard}>
                {isLoading || isAnswerLoading ? (
                  <View className={styles.loading}>
                    <Skeleton height='28px' />
                    <Skeleton height='28px' width='82%' />
                    <Skeleton height='28px' width='64%' />
                  </View>
                ) : entry.answer ? (
                  <AnswerContent
                    answer={entry.answer}
                    blocks={entry.blocks}
                    diagrams={entry.diagrams}
                    highlightedBlocks={entry.highlightedBlocks}
                  />
                ) : (
                  <View className={styles.loading}>
                    <Text className={styles.emptyText}>
                      {answerError === 'missing' ? '正文暂未发布' : '正文加载失败，请检查网络后重试'}
                    </Text>
                  </View>
                )}
              </View>

              <View className={styles.neighborsSection}>
                {neighborPosition > 0 && neighborTotal > 0 ? (
                  <View className={styles.neighborsMeta}>
                    <Text className={styles.neighborsMetaText}>
                      第 {neighborPosition} / {neighborTotal} 篇
                    </Text>
                    <Text className={styles.neighborsMetaHint}>连续阅读可切换上下篇</Text>
                  </View>
                ) : null}
                <View className={styles.neighbors}>
                  {previous ? (
                    <View className={styles.neighbor} onClick={() => goEntry(previous.id)}>
                      <View className={styles.neighborArrow}>
                        <ThemeIcon name='arrowleft' state='active' size='sm' className={styles.neighborArrowIcon} />
                      </View>
                      <View className={styles.neighborBody}>
                        <Text className={styles.neighborLabel}>上一篇</Text>
                        <Text className={styles.neighborTitle}>{displayTitle(previous.title)}</Text>
                      </View>
                    </View>
                  ) : null}
                  {next ? (
                    <View className={`${styles.neighbor} ${styles.neighborNext}`} onClick={() => goEntry(next.id)}>
                      <View className={styles.neighborBody}>
                        <Text className={styles.neighborLabel}>下一篇</Text>
                        <Text className={styles.neighborTitle}>{displayTitle(next.title)}</Text>
                      </View>
                      <View className={styles.neighborArrow}>
                        <ThemeIcon name='arrowright' state='active' size='sm' className={styles.neighborArrowIcon} />
                      </View>
                    </View>
                  ) : null}
                </View>
              </View>
            </View>

            <View className={styles.rail}>
              <Text className={styles.railTitle}>{section?.title ?? '本章节'}</Text>
              <Text className={styles.railHint}>{sectionRead}/{siblings.length} 已读</Text>
              {siblings.map((item, index) => (
                <View
                  key={item.id}
                  className={`${styles.railItem}${item.id === entry.id ? ` ${styles.railItemActive}` : ''}`}
                  onClick={() => item.id !== entry.id && goEntry(item.id)}
                >
                  <Text className={styles.railIndex}>{String(index + 1).padStart(2, '0')}</Text>
                  <Text className={styles.railText}>{displayTitle(item.title)}</Text>
                </View>
              ))}
            </View>
          </View>

          {feedbackOpen ? (
            <EntryFeedbackDialog
              entryId={entry.id}
              entryTitle={displayTitle(entry.title)}
              onClose={() => setFeedbackOpen(false)}
            />
          ) : null}
        </View>
      ) : null}
    </AppShell>
  )
}
