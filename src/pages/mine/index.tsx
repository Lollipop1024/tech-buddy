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
import { goAdminHome, goCategories, goFavorites, goHelp, goLogin, goTab } from '@/router'
import { SYNC_INTERVALS } from '@/services/sync'
import { useAuthStore } from '@/store/auth'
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
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)
  const isLoggedIn = Boolean(user)
  /** 云同步资格：已登录且微信登录时同意了昵称；手机号登录用户恒为 true */
  const canSync = isLoggedIn && Boolean(user?.nicknameConsent)
  const { theme, mode, resolvedMode, glassEnabled, setTheme, setMode, setGlassEnabled } = useThemeStore()
  const { stats, isLoading, catalog } = useCatalog()
  // 收藏计数与收藏页同源：使用解析后的收藏条目数，失效收藏不计入。
  const { favoriteEntries, state } = useUserLibrary()
  const { progress } = useReadingProgress()
  const now = useMemo(() => Date.now(), [])
  const dailyReads = useMemo(() => state.dailyReads ?? {}, [state.dailyReads])

  // 数据同步：从 store 读取配置与状态，页面 onShow 刷新以反映其它实例的写入
  const syncMeta = useSyncStore((storeState) => storeState.meta)
  const isSyncing = useSyncStore((storeState) => storeState.isSyncing)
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

  /** 立即同步：未登录或已登录但未授权昵称时改走登录入口，有资格则调 store 并用 Toast 反馈结果 */
  const handleSyncNow = async (): Promise<void> => {
    if (isSyncing) return
    if (!canSync) {
      goLogin()
      return
    }
    const result = await syncNow()
    // 失败详情（错误码 + 根因）由页面内联展示，Toast 只放短提示：
    // 微信 Toast 标题有长度上限，过长会被截断，反而看不到关键信息。
    await Taro.showToast({ title: result.message, icon: 'none', duration: 2000 })
  }

  /** 退出登录：只解除账户绑定，本机收藏与阅读记录原样保留 */
  const handleLogout = (): void => {
    Taro.showModal({
      title: '退出登录',
      content: '退出后本机数据仍会保留，但不再跨设备同步。',
      confirmText: '退出',
      confirmColor: '#EF4444',
      success: (result) => {
        if (!result.confirm) return
        logout()
        Taro.showToast({ title: '已退出登录', icon: 'none' })
      }
    })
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
    { value: String(favoriteEntries.length), label: '收藏知识点' },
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

  /**
   * 阅读历史条数：与收藏页的历史列表同源，只计仍存在于当前目录的条目。
   * 为什么不用 state.history.length：内容重新发布后历史里的旧 ID 会失效，
   * 按原始条数计数会出现与收藏同样的「计数有数、列表为空」。
   */
  const historyCount = useMemo(() => {
    if (!catalog) return 0
    const entryIds = new Set(catalog.entries.map((entry) => entry.id))
    return state.history.filter((item) => entryIds.has(item.entryId)).length
  }, [catalog, state.history])

  /** 服务行右侧摘要：收藏/历史展示条数，专题索引说明筛选方式，其余沿用配置 */
  const serviceExtra = (row: DesignServiceRow): string => {
    if (row.title === '我的收藏') return `${favoriteEntries.length} 条`
    if (row.title === '阅读历史') return `${historyCount} 条`
    if (row.title === '专题索引') return '按章节/更新'
    // 无摘要信息时返回空串，由调用方渲染方向箭头图标兜底
    return row.extra || ''
  }

  return (
    <AppShell active='mine'>
      {/* 资料行：未登录时点击进入登录页；已登录时摘要展示账户身份 */}
      <View className={styles.profile} onClick={() => { if (!isLoggedIn) goLogin() }}>
        <Image
          className={styles.avatar}
          src={profile.avatar || asset('default_avatar.gif')}
          mode='aspectFill'
        />
        <View className={styles.profileBody}>
          <Text className={styles.name}>
            {isLoggedIn && user?.nickname ? user.nickname : (profile.nickname || '面试备考者')}
          </Text>
          <Text className={styles.signature}>
            {isLoggedIn
              ? `${user?.phone ?? '微信账号'} · 已登录${profile.signature ? ` · ${profile.signature}` : ''}`
              : '未登录 · 点击登录并开启跨设备同步'}
          </Text>
        </View>
        <View className={styles.profileBadge}>
          <ThemeIcon name='circleuser' state={isLoggedIn ? 'active' : 'inactive'} size='sm' />
        </View>
      </View>

      {/* 账户状态条：明确告知「本机数据」与「云端账户」的边界，并给出唯一操作入口 */}
      <View className={styles.accountBar}>
        <Text className={styles.accountText}>
          {isLoggedIn ? '账户已绑定，收藏与阅读记录可跨设备同步' : '数据仅保存在本机，登录后自动关联账户'}
        </Text>
        <Text
          className={styles.accountAction}
          onClick={() => { if (isLoggedIn) handleLogout(); else goLogin() }}
        >
          {isLoggedIn ? '退出登录' : '去登录'}
        </Text>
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

          {/* 毛玻璃开关：只控制导航层与弹窗遮罩。卡片正文始终实底；引擎不支持模糊时自动回退，开关仍可切换 */}
          <View className={styles.appearanceGroup}>
            <Text className={styles.groupLabel}>毛玻璃效果</Text>
            <View className={styles.glassRow}>
              <View className={styles.glassCopy}>
                <Text className={styles.glassRowLabel}>导航栏与弹窗背景模糊</Text>
                <Text className={styles.groupHint}>卡片与正文始终实底；不支持的设备自动回退实底</Text>
              </View>
              <Switch
                className={styles.glassSwitch}
                checked={glassEnabled}
                color='var(--primary, #4f46e5)'
                onChange={(event) => setGlassEnabled(event.detail.value)}
              />
            </View>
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
              {themeLabel} · {resolvedMode === 'dark' ? '夜间' : '日间'} · 毛玻璃{glassEnabled ? '开' : '关'}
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
          {/* 自动同步开关：未登录时禁用，避免产生永远发不出去的同步任务 */}
          <View className={styles.syncRow}>
            <Text className={styles.syncRowLabel}>自动同步</Text>
            <Switch
              className={styles.syncSwitch}
              checked={syncMeta.enabled}
              disabled={!canSync}
              color='var(--primary, #4f46e5)'
              onChange={(event) => setEnabled(event.detail.value)}
            />
          </View>
          {!canSync ? (
            <View className={styles.loginBanner}>
              <Text className={styles.loginHint}>
                {isLoggedIn
                  ? '已登录但未授权昵称，暂不可云同步；授权后即可开启跨设备同步'
                  : '未登录，暂不可云同步；本机数据会暂存，登录后自动关联账户'}
              </Text>
              <Text className={styles.loginLink} onClick={() => goLogin()}>
                {isLoggedIn ? '授权昵称并同步' : '登录并同步'}
              </Text>
            </View>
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

          {/* 立即同步：未登录时作为登录入口（不看开关状态）；同步中禁用 */}
          <View
            className={`${styles.syncBtn}${isSyncing ? ` ${styles.syncBtnDisabled}` : ''}`}
            onClick={() => { if (!isSyncing) void handleSyncNow() }}
          >
            <Text>{isSyncing ? '同步中…' : canSync ? '立即同步' : '登录后同步'}</Text>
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
              {serviceExtra(row) ? (
                <Text className={styles.settingValue}>{serviceExtra(row)}</Text>
              ) : (
                // 无摘要信息时以方向箭头兜底，保持行尾视觉一致
                <ThemeIcon name='arrowright' state='inactive' size='sm' />
              )}
            </View>
          ))}
        </View>
      </View>
    </AppShell>
  )
}
