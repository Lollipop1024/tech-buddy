import { Image, Switch, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useEffect, useMemo } from 'react'
import { asset } from '@/assets/icons'
import ThemeIcon from '@/components/design/ThemeIcon'
import ReadingCalendar from '@/components/knowledge/ReadingCalendar'
import AppShell from '@/components/layout/AppShell'
import { Skeleton } from '@/components/ui'
import { MINE_SERVICES } from '@/mock/design-data'
import { useCatalog, useReadingProgress, useUserLibrary } from '@/hooks/useKnowledge'
import { goAdminHome, goCategories, goFavorites, goHelp, goTab } from '@/router'
import { SYNC_INTERVALS } from '@/services/sync'
import { useSyncStore } from '@/store/sync'
import { useThemeStore } from '@/store/useThemeStore'
import { useUserStore } from '@/store/user'
import { MODE_OPTIONS, THEME_OPTIONS, themes } from '@/theme'
import type { DesignServiceRow } from '@/types/design'
import { buildMonthDays, calcStreak, countActiveDays } from '@/utils/reading-calendar'
import { formatRelativeTime, formatUntilTime } from '@/utils/sync-format'
import type { SyncStatus } from '@/utils/sync-meta'
import styles from './index.module.scss'

/** 同步状态徽标文案与样式类 */
const SYNC_STATUS_VIEW: Record<SyncStatus, { label: string; className: string }> = {
  idle: { label: '待同步', className: '' },
  syncing: { label: '同步中', className: styles.syncBadgeSyncing },
  success: { label: '已同步', className: styles.syncBadgeSuccess },
  failed: { label: '同步失败', className: styles.syncBadgeFailed }
}

/** 我的：用户资料、阅读统计、主题切换与服务入口 */
export default function Mine() {
  const profile = useUserStore((state) => state.profile)
  const { theme, mode, resolvedMode, setTheme, setMode } = useThemeStore()
  const { stats, isLoading } = useCatalog()
  const { favorites, state } = useUserLibrary()
  const { progress } = useReadingProgress()
  const now = useMemo(() => Date.now(), [])
  const dailyReads = useMemo(() => state.dailyReads ?? {}, [state.dailyReads])

  // 数据同步：从 store 读取配置与状态，页面 onShow 刷新以反映其它实例的写入
  const syncMeta = useSyncStore((storeState) => storeState.meta)
  const isSyncing = useSyncStore((storeState) => storeState.isSyncing)
  const hasIdentity = useSyncStore((storeState) => storeState.hasIdentity)
  const setEnabled = useSyncStore((storeState) => storeState.setEnabled)
  const setIntervalMs = useSyncStore((storeState) => storeState.setInterval)
  const syncNow = useSyncStore((storeState) => storeState.syncNow)
  const refreshSync = useSyncStore((storeState) => storeState.refresh)
  const syncView = SYNC_STATUS_VIEW[syncMeta.status] ?? SYNC_STATUS_VIEW.idle
  const lastSyncText = formatRelativeTime(syncMeta.lastSyncedAt, now) || '从未同步'
  const nextSyncText = syncMeta.enabled
    ? (formatUntilTime(syncMeta.nextSyncAt, now) || '即将同步')
    : '已关闭'

  useEffect(() => {
    refreshSync()
  }, [refreshSync])

  /** 立即同步：调 store 并用 Toast 反馈结果 */
  const handleSyncNow = async (): Promise<void> => {
    if (isSyncing) return
    const result = await syncNow()
    await Taro.showToast({ title: result.message, icon: 'none', duration: 2000 })
  }

  /** 整月日历与连续数据均来自本地 dailyReads，不上传云端 */
  const monthDays = useMemo(() => {
    const date = new Date(now)
    return buildMonthDays(dailyReads, date.getFullYear(), date.getMonth(), now)
  }, [dailyReads, now])
  const streak = useMemo(() => calcStreak(dailyReads, now), [dailyReads, now])
  const activeDays = useMemo(() => countActiveDays(dailyReads, 30, now), [dailyReads, now])

  /** 当前风格 × 实际模式的变量组合，供预览区直接渲染样例 */
  const appearanceVars = useMemo(() => themes[theme][resolvedMode], [theme, resolvedMode])
  const themeLabel = THEME_OPTIONS.find((option) => option.name === theme)?.label ?? theme

  const statsView = [
    { value: String(progress.readTotal), label: '已读知识点' },
    { value: String(favorites.length), label: '收藏知识点' },
    { value: String(stats?.sectionCount ?? 0), label: '章节' },
    { value: String(stats?.entryCount ?? 0), label: '已收录知识点' }
  ]

  /** 服务行跳转：tab 用 goTab，其他用语义化路由函数 */
  const handleService = (row: DesignServiceRow): void => {
    if (!row.url) return
    // 历史入口带 tab=history，需要与收藏区分，避免跳错初始页
    if (row.url.includes('tab=history')) goFavorites('history')
    else if (row.url.includes('favorites')) goFavorites()
    else if (row.url.includes('categories')) goCategories()
    else if (row.url.includes('help')) goHelp()
    else if (row.url.includes('admin')) goAdminHome()
    else goTab('home')
  }

  /** 服务行右侧摘要：收藏/历史展示条数，专题索引说明筛选方式，其余沿用配置 */
  const serviceExtra = (row: DesignServiceRow): string => {
    if (row.title === '我的收藏') return `${favorites.length} 条`
    if (row.title === '阅读历史') return `${state.history.length} 条`
    if (row.title === '专题索引') return '按章节/更新'
    return row.extra || '→'
  }

  return (
    <AppShell active='mine'>
      <View className={styles.profile}>
        <Image
          className={styles.avatar}
          src={profile.avatar || asset('default_avatar.gif')}
          mode='aspectFill'
        />
        <View className={styles.profileBody}>
          <Text className={styles.name}>{profile.nickname || '面试备考者'}</Text>
          <Text className={styles.signature}>{profile.signature || '按专题梳理面试知识点'}</Text>
        </View>
      </View>

      {/* 目录加载中给骨架屏：统计行 + 日历卡占位，避免数字从 0 跳变 */}
      {isLoading ? (
        <View className={styles.loadingArea}>
          <Skeleton height='64px' />
          <Skeleton height='220px' style={{ marginTop: 16 }} />
        </View>
      ) : (
      <>
      <View className={styles.stats}>
        {statsView.map((item) => (
          <View key={item.label} className={styles.stat}>
            <Text className={styles.statValue}>{item.value}</Text>
            <Text className={styles.statLabel}>{item.label}</Text>
          </View>
        ))}
      </View>

      <View className={styles.section}>
        <View className={styles.sectionHead}>
          <View className={styles.sectionIcon}><ThemeIcon name='history' state='active' size='sm' /></View>
          <Text className={styles.sectionTitle}>阅读日历</Text>
        </View>
        <View className={styles.calendarCard}>
          <ReadingCalendar days={monthDays} variant='month' />
          <Text className={styles.calendarSummary}>
            连续阅读 {streak} 天 · 近 30 天活跃 {activeDays} 天
          </Text>
        </View>
      </View>
      </>
      )}

      <View className={styles.section}>
        <View className={styles.sectionHead}>
          <View className={styles.sectionIcon}><ThemeIcon name='bookopen' state='active' size='sm' /></View>
          <Text className={styles.sectionTitle}>阅读进度</Text>
        </View>
        <View className={styles.progressCard}>
          {progress.byDirection.map((item) => (
            <View key={item.directionId} className={styles.progressRow}>
              <View className={styles.progressHead}>
                <Text className={styles.progressName}>{item.name}</Text>
                <Text className={styles.progressCount}>{item.read}/{item.total}</Text>
              </View>
              <View className={styles.progressTrack}>
                <View
                  className={styles.progressFill}
                  style={{
                    width: `${item.total > 0 ? Math.min(100, Math.round((item.read / item.total) * 100)) : 0}%`
                  }}
                />
              </View>
            </View>
          ))}
        </View>
      </View>

      {/*
        外观：主题风格与明暗模式合并为统一配置体系。
        两个维度正交可任意组合（每套风格均已定义明/暗取值），切换即时生效并持久化；
        下方组合预览展示当前风格 × 实际模式的真实取值，切换前即可看到效果。
      */}
      <View className={styles.section}>
        <View className={styles.sectionHead}>
          <View className={styles.sectionIcon}><ThemeIcon name='settings' state='active' size='sm' /></View>
          <Text className={styles.sectionTitle}>外观</Text>
          <Text className={styles.sectionHint}>风格与明暗模式组合，切换即时生效</Text>
        </View>
        <View className={styles.appearanceCard}>
          {/* 视觉风格维度：三套风格，chip 内色点取各自 --primary 预览 */}
          <View className={styles.appearanceGroup}>
            <Text className={styles.groupLabel}>视觉风格</Text>
            <View className={styles.themeChips}>
              {THEME_OPTIONS.map((option) => (
                <View
                  key={option.name}
                  className={`${styles.themeChip}${option.name === theme ? ` ${styles.themeChipActive}` : ''}`}
                  onClick={() => option.name !== theme && setTheme(option.name)}
                >
                  <View
                    className={styles.themeDot}
                    style={{ background: themes[option.name].light['--primary'] }}
                  />
                  <Text>{option.label}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* 明暗模式维度：日间 / 夜间 / 跟随系统；跟随系统时标注当前实际生效模式 */}
          <View className={styles.appearanceGroup}>
            <Text className={styles.groupLabel}>明暗模式</Text>
            <View className={styles.modeChips}>
              {MODE_OPTIONS.map((option) => (
                <View
                  key={option.name}
                  className={`${styles.themeChip}${option.name === mode ? ` ${styles.themeChipActive}` : ''}`}
                  onClick={() => option.name !== mode && setMode(option.name)}
                >
                  <Text>
                    {option.label}
                    {option.name === 'system' ? `（${resolvedMode === 'dark' ? '夜间' : '日间'}）` : ''}
                  </Text>
                </View>
              ))}
            </View>
            <Text className={styles.groupHint}>跟随系统时随手机设置自动切换</Text>
          </View>

          {/* 组合预览：直接取当前风格 × 实际模式的变量值渲染样例，所见即所得 */}
          <View className={styles.previewBox}>
            <Text className={styles.previewLabel}>当前组合预览</Text>
            <View
              className={styles.previewSurface}
              style={{ background: appearanceVars['--bg'], borderColor: appearanceVars['--border'] }}
            >
              <View className={styles.previewDot} style={{ background: appearanceVars['--primary'] }} />
              <Text style={{ color: appearanceVars['--text'] }}>示例文字</Text>
              <View
                className={styles.previewTag}
                style={{ background: appearanceVars['--primary-soft'], color: appearanceVars['--primary'] }}
              >
                <Text>标签</Text>
              </View>
            </View>
            <Text className={styles.previewDesc}>
              {themeLabel} · {resolvedMode === 'dark' ? '夜间' : '日间'}
            </Text>
          </View>
        </View>
      </View>

      {/*
        数据同步：用户可控的跨设备同步。开关默认关闭；开启后按档位自动同步，
        关闭时仅手动「立即同步」触发。两次同步间本地操作暂存于 app:knowledge-state，
        下次同步统一上传合并（docs/data-model.md §5.2）。
      */}
      <View className={styles.section}>
        <View className={styles.sectionHead}>
          <View className={styles.sectionIcon}><ThemeIcon name='settings' state='active' size='sm' /></View>
          <Text className={styles.sectionTitle}>数据同步</Text>
          <Text className={styles.sectionHint}>收藏与阅读记录跨设备合并</Text>
        </View>
        <View className={styles.syncCard}>
          {/* 自动同步开关：无 openid 时禁用并提示 */}
          <View className={styles.syncRow}>
            <Text className={styles.syncRowLabel}>自动同步</Text>
            <Switch
              className={styles.syncSwitch}
              checked={syncMeta.enabled}
              disabled={!hasIdentity}
              color='var(--primary, #4f46e5)'
              onChange={(event) => setEnabled(event.detail.value)}
            />
          </View>
          {!hasIdentity ? (
            <Text className={styles.groupHint}>未登录，暂不可云同步；可手动同步仅本机数据</Text>
          ) : null}

          {/* 间隔档位：三档互斥；关闭时灰显但保留选择 */}
          <View className={styles.syncIntervals}>
            {SYNC_INTERVALS.map((option) => (
              <View
                key={option.value}
                className={`${styles.syncIntervalChip}${option.value === syncMeta.intervalMs ? ` ${styles.syncIntervalActive}` : ''}${!syncMeta.enabled ? ` ${styles.syncIntervalDisabled}` : ''}`}
                onClick={() => syncMeta.enabled && setIntervalMs(option.value)}
              >
                <Text>{option.label}</Text>
              </View>
            ))}
          </View>
          <Text className={styles.groupHint}>后台无法常驻，到期后在使用小程序时自动同步</Text>

          {/* 状态信息：当前状态 / 上次同步 / 下次自动同步 */}
          <View className={styles.syncStatusArea}>
            <View className={styles.syncStatusRow}>
              <Text className={styles.syncStatusLabel}>当前状态</Text>
              <Text className={`${styles.syncBadge} ${syncView.className}`}>{syncView.label}</Text>
            </View>
            <View className={styles.syncStatusRow}>
              <Text className={styles.syncStatusLabel}>上次同步</Text>
              <Text>{lastSyncText}</Text>
            </View>
            <View className={styles.syncStatusRow}>
              <Text className={styles.syncStatusLabel}>下次自动同步</Text>
              <Text>{nextSyncText}</Text>
            </View>
            {syncMeta.status === 'failed' && syncMeta.lastError ? (
              <Text className={styles.syncError}>{syncMeta.lastError}，可点击立即同步重试</Text>
            ) : null}
          </View>

          {/* 立即同步：开关关闭时也可手动触发；进行中或无身份时禁用 */}
          <View
            className={`${styles.syncBtn}${isSyncing || !hasIdentity ? ` ${styles.syncBtnDisabled}` : ''}`}
            onClick={() => { if (hasIdentity && !isSyncing) void handleSyncNow() }}
          >
            <Text>{isSyncing ? '同步中…' : '立即同步'}</Text>
          </View>
        </View>
      </View>

      <View className={styles.section}>
        <View className={styles.sectionHead}>
          <View className={styles.sectionIcon}><ThemeIcon name='grid' state='active' size='sm' /></View>
          <Text className={styles.sectionTitle}>更多服务</Text>
        </View>
        <View className={styles.services}>
          {MINE_SERVICES.map((row) => (
            <View key={row.title} className={styles.serviceRow} onClick={() => handleService(row)}>
              <View className={styles.settingLeft}>
                <ThemeIcon name={row.icon} state='inactive' size='sm' className={styles.icon} />
                <Text>{row.title}</Text>
              </View>
              <Text className={styles.settingValue}>{serviceExtra(row)}</Text>
            </View>
          ))}
        </View>
      </View>
    </AppShell>
  )
}
