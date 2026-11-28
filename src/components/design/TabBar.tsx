/**
 * 移动端自绘底部 TabBar：首页 / 专题 / 收藏 / 我的。
 * 桌面端由 AppShell 隐藏此组件并改用顶部导航；两端统一通过 goTab 切换。
 *
 * 图标统一走 ThemeIcon：选中态取主题主色、未选中态取主题弱色，
 * 随三套主题与日/夜模式自动切换，不再使用颜色写死的旧 SVG。
 */
import { Text, View } from '@tarojs/components'
import { TAB_KEYS, TAB_LABELS } from '@/mock/design-data'
import { goTab } from '@/router'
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

/** 底部 tab 组件 */
export default function TabBar({ active }: { active: NavActive }) {
  return (
    <View className={styles.tabBar}>
      <View className={styles.tabRow}>
        {TAB_KEYS.map((key, index) => {
          const isActive = key === active
          return (
            <View
              key={key}
              className={styles.tabItem}
              onClick={() => {
                if (!isActive) goTab(key)
              }}
            >
              <ThemeIcon name={TAB_ICONS[key]} state={isActive ? 'active' : 'inactive'} size='md' className={styles.tabIcon} />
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
