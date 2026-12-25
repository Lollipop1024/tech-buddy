import { Text, View } from '@tarojs/components'
import { useEffect, useMemo, useState } from 'react'
import ThemeIcon from '@/components/design/ThemeIcon'
import AppShell from '@/components/layout/AppShell'
import DirectionCard from '@/components/knowledge/DirectionCard'
import EntryListItem from '@/components/knowledge/EntryListItem'
import ReadingCalendar from '@/components/knowledge/ReadingCalendar'
import ResumeReadingDialog from '@/components/knowledge/ResumeReadingDialog'
import { Skeleton } from '@/components/ui'
import { useDailyGreeting } from '@/hooks/useDailyGreeting'
import { useCatalog, useDirectionViews, useUserLibrary } from '@/hooks/useKnowledge'
import {
  buildCatalogKey,
  displaySummary,
  displayTitle,
  findEntry,
  findReadingProgress
} from '@/services/knowledge'
import { goCategories, goEntry, goFavorites, goMine } from '@/router'
import { pickDailyEntry, pickReviewEntries } from '@/utils/daily-content'
import { entrySourceInfo } from '@/utils/entry-source'
import {
  buildRecentDays,
  calcStreak,
  countActiveDays,
  formatDateLabel,
  localDateKey
} from '@/utils/reading-calendar'
import styles from './index.module.scss'

/** 本次 JS 运行时是否已提示过恢复；冷启动前不重复弹窗 */
let resumePromptShown = false

/** 仅 7 天内的阅读位置才弹窗：更旧的记录仍在首页展示，但不打断用户 */
const RESUME_PROMPT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

/**
 * 首页 v2：今日问候 + 一句考点 + 方向导航 + 阅读日历 + 回头看看。
 * 全库统计收敛到「我的」页；最近更新不再列条目，只保留直达专题页时间视图的入口。
 */
export default function Home() {
  const { catalog, info, isLoading, error, refresh } = useCatalog()
  const { views } = useDirectionViews()
  const { history, favoriteEntries, state, ownerKey, clearProgress } = useUserLibrary()
  const { greeting } = useDailyGreeting()
  const [shuffleOffset, setShuffleOffset] = useState(0)
  const [showResumePrompt, setShowResumePrompt] = useState(false)
  const [now] = useState(() => Date.now())

  const catalogKey = catalog ? buildCatalogKey(catalog) : ''
  const dateKey = localDateKey(now)
  /** 仅展示与当前用户 + 当前题库匹配、且条目仍存在的记录 */
  const resumeRecord = useMemo(() => {
    if (!catalog || !catalogKey) return null
    const record = findReadingProgress(state, ownerKey, catalogKey)
    if (!record || !findEntry(catalog, record.entryId)) return null
    return record
  }, [catalog, catalogKey, state, ownerKey])
  const resumeEntry = resumeRecord && catalog ? findEntry(catalog, resumeRecord.entryId) : null
  const positionLabel = resumeRecord && resumeRecord.position > 0 && resumeRecord.total > 0
    ? `第 ${resumeRecord.position} / ${resumeRecord.total} 篇`
    : '章节内位置未记录'

  useEffect(() => {
    if (resumePromptShown || !resumeRecord || !resumeEntry) return
    if (Date.now() - resumeRecord.updatedAt > RESUME_PROMPT_MAX_AGE_MS) return
    resumePromptShown = true
    setShowResumePrompt(true)
  }, [resumeRecord, resumeEntry])

  const handleResume = (): void => {
    setShowResumePrompt(false)
    if (!resumeRecord) return
    goEntry(resumeRecord.entryId, true, resumeRecord.scrollTop, resumeEntry?.directionId)
  }

  const handleRestart = (): void => {
    setShowResumePrompt(false)
    if (!resumeRecord || !catalogKey) return
    clearProgress(catalogKey)
    goEntry(resumeRecord.entryId, true, 0, resumeEntry?.directionId)
  }

  const handleDismiss = (): void => {
    setShowResumePrompt(false)
  }

  const handleClearRecord = (): void => {
    if (catalogKey) clearProgress(catalogKey)
  }

  // 方向卡片已读数：按条目所属方向匹配阅读历史，帮助定位上次所在方向。
  const readByDirection = useMemo(() => {
    const readIds = new Set(history.map((item) => item.entryId))
    const result: Record<string, number> = {}
    for (const view of views) {
      result[view.direction.id] = view.entries.filter((entry) => readIds.has(entry.id)).length
    }
    return result
  }, [views, history])

  /** 今日派生数据全部来自本地 dailyReads / history，不请求网络 */
  const dailyReads = useMemo(() => state.dailyReads ?? {}, [state.dailyReads])
  const todayReadCount = useMemo(
    () => history.filter((item) => localDateKey(item.readAt) === dateKey).length,
    [history, dateKey]
  )
  const streak = useMemo(() => calcStreak(dailyReads, now), [dailyReads, now])
  const activeDays = useMemo(() => countActiveDays(dailyReads, 30, now), [dailyReads, now])
  const recentDays = useMemo(() => buildRecentDays(dailyReads, 14, now), [dailyReads, now])
  const recentReadCount = recentDays.reduce((total, day) => total + day.count, 0)

  /** 今日推荐：同一天稳定；「换一篇」只改 offset，不改变历史与目录 */
  const dailyPick = useMemo(
    () => pickDailyEntry(catalog, history, dateKey, shuffleOffset),
    [catalog, history, dateKey, shuffleOffset]
  )
  // 主文案只展示清洗后的题目标题；摘要经 displaySummary 过滤「答案：」前缀与 Markdown 表格后降级为副文案。
  const dailyPoint = dailyPick ? displayTitle(dailyPick.title) : ''
  const dailySummary = dailyPick ? displaySummary(dailyPick) : ''
  // 来源信息：清洗后的来源名 + 章节 + 时长，三者分列展示，缺项自动省略
  const dailySource = dailyPick ? entrySourceInfo(dailyPick) : null
  const dailyMetaParts = [
    dailyPick?.sectionTitle || '',
    dailyPick ? `约 ${dailyPick.minutes} 分钟` : ''
  ].filter(Boolean)

  /** 回头看看：30 天前读过且未收藏的条目，最多 3 条 */
  const reviewEntries = useMemo(
    () => pickReviewEntries(catalog, history, favoriteEntries, now),
    [catalog, history, favoriteEntries, now]
  )

  const handleOpenDaily = (): void => {
    if (dailyPick) goEntry(dailyPick.id, true, 0, dailyPick.directionId)
  }

  const handleShuffle = (): void => {
    setShuffleOffset((current) => current + 1)
  }

  return (
    <AppShell active='home'>
      <View className={styles.hero}>
        {/* 柔光装饰：两层径向渐变替代旧式单一大圆，不承载信息 */}
        <View className={styles.heroGlow} />
        <View className={styles.heroGlowSoft} />

        <View className={styles.dateLine}>
          <View className={styles.dateDot} />
          <Text>{formatDateLabel(now)}</Text>
        </View>
        <View className={styles.greeting}>
          <View className={styles.greetingBar} />
          <Text className={styles.greetingText}>{greeting?.text ?? '正在准备今天的问候…'}</Text>
        </View>
        <Text className={styles.title}>{catalog?.meta.title ?? '面试知识库'}</Text>
        <Text className={styles.description}>
          {catalog?.meta.description ?? '按前端、后端、AI、场景四个方向整理面试知识点'}
        </Text>
        <View className={styles.todayStats}>
          <View className={styles.todayStat}>
            <Text className={styles.todayValue}>{todayReadCount}</Text>
            <Text className={styles.todayLabel}>今日读过（篇）</Text>
          </View>
          <View className={styles.statDivider} />
          <View className={styles.todayStat}>
            <Text className={styles.todayValue}>{streak}</Text>
            <Text className={styles.todayLabel}>连续阅读（天）</Text>
          </View>
          <View className={styles.statDivider} />
          <View className={styles.todayStat}>
            <Text className={styles.todayValue}>{activeDays}</Text>
            <Text className={styles.todayLabel}>近 30 天活跃</Text>
          </View>
        </View>
        {info.warning ? <Text className={styles.notice}>{info.warning}</Text> : null}
      </View>

      {/*
        首页只保留搜索入口，不内嵌输入框：搜索功能与关键词状态统一收敛到专题页，
        避免两处输入框各自维护状态、各改一份样式的重复成本。
      */}
      <View className={styles.searchEntry} onClick={() => goCategories('', '', 'section', true)}>
        <ThemeIcon name='search' size='md' state='inactive' />
        <Text className={styles.searchPlaceholder}>搜索知识点、章节或标签</Text>
      </View>

      {/* 目录加载反馈：失败给错误卡与重试，加载中给骨架屏，避免空白等待与数字跳变 */}
      {error ? (
        <View className={styles.errorCard}>
          <Text className={styles.errorText}>目录加载失败，请检查网络后重试</Text>
          <Text className={styles.retryBtn} onClick={() => refresh()}>重新加载</Text>
        </View>
      ) : isLoading ? (
        <View className={styles.loadingArea}>
          <Skeleton height='128px' />
          <Skeleton height='176px' style={{ marginTop: 12 }} />
          <Skeleton height='160px' style={{ marginTop: 12 }} />
        </View>
      ) : (
      <>
      <View className={styles.dailyCard}>
        <View className={styles.dailyHead}>
          <Text className={styles.dailyLabel}>今日推荐</Text>
          <Text className={styles.dailyShuffle} onClick={handleShuffle}>换一篇</Text>
        </View>
        <Text className={styles.dailyPoint}>{dailyPoint || '正在整理今日推荐…'}</Text>
        {dailySummary ? <Text className={styles.dailySummary}>{dailySummary}</Text> : null}
        {/* 来源信息：来源名带图标独立成行，章节与时长作为次级元信息，便于扫读定位出处 */}
        <View className={styles.dailySourceRow}>
          {dailySource ? (
            <View className={styles.dailySourceBadge}>
              <ThemeIcon name='source' size='sm' state='inactive' />
              <Text className={styles.dailySourceLabel}>{dailySource.label}</Text>
            </View>
          ) : null}
          {dailyMetaParts.length ? (
            <Text className={styles.dailyMeta}>{dailyMetaParts.join(' · ')}</Text>
          ) : null}
        </View>
        <View className={styles.dailyPrimary} onClick={handleOpenDaily}>开始阅读</View>
      </View>

      {resumeEntry && resumeRecord ? (
        <View className={styles.continue}>
          <View className={styles.continueBody} onClick={handleResume}>
            <Text className={styles.sectionLabel}>当前阅读记录</Text>
            <Text className={styles.continueTitle}>{displayTitle(resumeEntry.title)}</Text>
            {/* 来源行与今日推荐同构：章节名走同款浅主色徽标（带图标），位置信息作次级元信息 */}
            <View className={styles.dailySourceRow}>
              <View className={styles.dailySourceBadge}>
                <ThemeIcon name='source' size='sm' state='inactive' />
                <Text className={styles.dailySourceLabel}>{resumeRecord.sectionTitle || '章节'}</Text>
              </View>
              <Text className={styles.dailyMeta}>{positionLabel}</Text>
            </View>
          </View>
          <View className={styles.continueActions}>
            <View className={styles.continueAction} onClick={handleResume}>继续</View>
            <Text className={styles.textAction} onClick={handleRestart}>重来</Text>
            <Text className={styles.clearAction} onClick={handleClearRecord}>清除</Text>
          </View>
        </View>
      ) : null}

      <View className={styles.overview}>
        <View className={styles.directionPane}>
          <View className={styles.sectionHead}>
            <View className={styles.sectionIcon}><ThemeIcon name='grid' state='active' size='sm' /></View>
            <Text className={styles.sectionTitle}>技术方向</Text>
            <View className={styles.sectionMore} onClick={() => goCategories()}>
              <Text>全部章节</Text>
              <ThemeIcon name='arrowright' state='active' size='sm' />
            </View>
          </View>
          <View className={styles.grid}>
            {views.map((view, index) => (
              <DirectionCard
                key={view.direction.id}
                className={styles.gridItem}
                motionDelay={index * 60}
                view={view}
                readCount={readByDirection[view.direction.id] ?? 0}
                onClick={() => goCategories(view.direction.id)}
              />
            ))}
          </View>
        </View>

        <View className={styles.calendarPane}>
          <View className={styles.sectionHead}>
            <View className={styles.sectionIcon}><ThemeIcon name='history' state='active' size='sm' /></View>
            <Text className={styles.sectionTitle}>阅读日历</Text>
            <View className={styles.sectionMore} onClick={() => goMine()}>
              <Text>完整日历</Text>
              <ThemeIcon name='arrowright' state='active' size='sm' />
            </View>
          </View>
          <View className={styles.calendarCard}>
            <ReadingCalendar days={recentDays} variant='compact' />
            <Text className={styles.calendarSummary}>近 14 天阅读 {recentReadCount} 次</Text>
          </View>
        </View>
      </View>
      </>
      )}

      {reviewEntries.length > 0 ? (
        <View className={styles.section}>
          <View className={styles.sectionHead}>
            <View className={styles.sectionIcon}><ThemeIcon name='bookopen' state='active' size='sm' /></View>
            <Text className={styles.sectionTitle}>回头看看</Text>
            <View className={styles.sectionMore} onClick={() => goFavorites('history')}>
              <Text>阅读历史</Text>
              <ThemeIcon name='arrowright' state='active' size='sm' />
            </View>
          </View>
          <Text className={styles.sectionHint}>30 天前读过、还没收藏的条目</Text>
          <View className={styles.list}>
            {reviewEntries.map((entry) => (
              <EntryListItem
                key={entry.id}
                entry={entry}
                index={null}
                showSection
                onClick={() => goEntry(entry.id, true, 0, entry.directionId)}
              />
            ))}
          </View>
        </View>
      ) : null}

      <View className={styles.updateEntry} onClick={() => goCategories('', '', 'updated')}>
        <View className={styles.updateIcon}>
          <ThemeIcon name='history' size='md' state='active' />
        </View>
        <View className={styles.updateBody}>
          <Text className={styles.updateTitle}>最近更新</Text>
          <Text className={styles.updateDesc}>按更新时间浏览全库内容</Text>
        </View>
        <View className={styles.updateArrow}>
          <ThemeIcon name='arrowright' state='active' size='md' />
        </View>
      </View>

      <View className={styles.footnote}>
        <Text>收藏 {favoriteEntries.length} 条 · 数据更新于 {catalog?.meta.updatedAt ?? '—'}</Text>
      </View>

      {showResumePrompt && resumeRecord && resumeEntry ? (
        <ResumeReadingDialog
          title={displayTitle(resumeEntry.title)}
          sectionTitle={resumeRecord.sectionTitle}
          positionLabel={positionLabel}
          onContinue={handleResume}
          onRestart={handleRestart}
          onDismiss={handleDismiss}
        />
      ) : null}
    </AppShell>
  )
}
