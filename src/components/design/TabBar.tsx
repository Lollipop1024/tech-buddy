/**
 * 移动端自绘底部 TabBar：首页 / 专题 / 收藏 / 我的。
 * 桌面端由 AppShell 隐藏此组件并改用顶部导航；两端统一通过 goTab 切换。
 *
 * 图标统一走 ThemeIcon：选中态取主题主色、未选中态取主题弱色，
 * 随六套主题与日/夜模式自动切换，不再使用颜色写死的旧 SVG。
 *
 * 选中反馈：tab 切换走 switchTab 复用页面实例，已打开 tab 的底栏不会销毁重建；
 * 因此同时支持两条路径触发「图标上跳」（tb-motion-tab-jump）：
 * 1) 首次进入新 tab 页：用模块级待播标记在挂载后消费一次；
 * 2) 切换到已打开的 tab：订阅 onTabSwitch 事件驱动，先清空再置位保证动画可重播。
 * 冷启动 / 首次进页不播。
 */
import { Text, View } from '@tarojs/components'
import { nextTick } from '@tarojs/taro'
import { useEffect, useState } from 'react'
import { TAB_KEYS, TAB_LABELS } from '@/mock/design-data'
import { goTab, onTabSwitch } from '@/router'
import type { NavActive, TabKey } from '@/types/design'
import ThemeIcon from './ThemeIcon'
import styles from './design.module.scss'

/** tab 语义图标映射（ThemeIcon 的 MenuIconName） */
const TAB_ICONS: Record<TabKey, 'home' | 'bookopen' | 'bookmark' | 'circleuser'> = {
  home: 'home',
  categories: 'bookopen',
  favorites: 'bookmark',
  mine: 'circleuser'
}

/** 用户点击切 tab 后待播放上跳的目标；由旧实例写入、新实例挂载时消费一次 */
let pendingTabJump: TabKey | null = null

/** 记录用户主动点击的切 tab 目标，供重建后的 TabBar 消费 */
function markPendingTabJump(key: TabKey): void {
  pendingTabJump = key
}

/** 读取并清空待播标记，保证一次点击只触发一次上跳 */
function consumePendingTabJump(): TabKey | null {
  const key = pendingTabJump
  pendingTabJump = null
  return key
}

/** 底部 tab 组件 */
export default function TabBar({ active }: { active: NavActive }) {
  // 挂载时一次性消费待播标记（首次进入新 tab 页）；useState 惰性初始化避免重渲染重复消费。
  const [jumpKey, setJumpKey] = useState<TabKey | null>(consumePendingTabJump)

  // switchTab 复用已打开页面时组件不会重挂载，改为订阅切页事件驱动动画；
  // 先清空再下一帧置位，确保 icon 的动画类经历「无→有」变化从而每次都重播。
  useEffect(
    () =>
      onTabSwitch((key) => {
        setJumpKey(null)
        nextTick(() => setJumpKey(key))
      }),
    []
  )

  return (
    <View className={styles.tabBar}>
      <View className={styles.tabRow}>
        {TAB_KEYS.map((key, index) => {
          const isActive = key === active
          // 只对本次切换命中的选中项叠加动画类；其余项与首次进页保持静止。
          const iconClass = isActive && jumpKey === key ? `${styles.tabIcon} tb-motion-tab-jump` : styles.tabIcon
          return (
            <View
              key={key}
              className={styles.tabItem}
              onClick={() => {
                if (!isActive) {
                  markPendingTabJump(key)
                  goTab(key)
                }
              }}
            >
              <ThemeIcon name={TAB_ICONS[key]} state={isActive ? 'active' : 'inactive'} size='md' className={iconClass} />
              <Text className={isActive ? styles.tabLabelActive : styles.tabLabel}>
                {TAB_LABELS[index]}
              </Text>
            </View>
          )
        })}
      </View>
      <View className={styles.indicator}>
        <View className={styles.indicatorBar} />
      </View>
    </View>
  )
}
