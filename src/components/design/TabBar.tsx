import { View, Text } from '@tarojs/components'
import type { TabKey } from '@/types/design'
import { TAB_LABELS } from '@/mock/design-data'
import { goTab } from '@/router'
import Icon from './Icon'
import styles from './design.module.scss'

/** 4 个 tab 与页面标识的固定顺序（与 app.config.ts 注册顺序一致） */
const TAB_KEYS: readonly TabKey[] = ['home', 'practice', 'bank', 'mine']

/** tab 图标资源：选中态为蓝色 SVG，未选中态为灰色 SVG（设计稿每页各导出一套） */
const TAB_ICONS: Record<TabKey, { active: string; inactive: string }> = {
  home: { active: 'home2.svg', inactive: 'home.svg' },
  practice: { active: 'pencilline1.svg', inactive: 'pencilline.svg' },
  mine: { active: 'circleuser.svg', inactive: 'circleuser0.svg' },
  bank: { active: '', inactive: '' }
}

/**
 * 渲染「题库」图标：设计稿由外框描边 + 两条矢量叠合而成，
 * 选中时两套矢量与描边同时切换为品牌蓝。
 * @param active - 当前是否选中题库 tab
 */
function BankGlyph({ active }: { active: boolean }) {
  const outline = `${styles.bankOutline}${active ? ` ${styles.bankOutlineActive}` : ''}`
  return (
    <View className={styles.tabIconBox}>
      <View className={outline} />
      <Icon
        name={active ? 'Vector_2_515.svg' : 'Vector_2_177.svg'}
        className={styles.bankGlyphA}
      />
      <Icon
        name={active ? 'Vector_2_516.svg' : 'Vector_2_178.svg'}
        className={styles.bankGlyphB}
      />
    </View>
  )
}

/**
 * 设计稿底部 tabBar（白底 + 1px 上边框 + 4 图标 + Home indicator）。
 * 采用自绘而非微信原生 tabBar：原生 tabBar 无法还原图标选中色、字重与底部指示条，
 * 且 H5 / 小程序两端需保持一致，因此统一由 goTab() 做 reLaunch。
 * @param props.active - 当前所在页面，用于选中态与避免重复跳转
 */
export default function TabBar({ active }: { active: TabKey }) {
  return (
    <View className={styles.tabBar}>
      <View className={styles.tabRow}>
        {TAB_KEYS.map((key, index) => {
          const isActive = key === active
          const icon = TAB_ICONS[key]
          return (
            <View
              key={key}
              className={styles.tabItem}
              onClick={() => {
                if (!isActive) goTab(key)
              }}
            >
              {key === 'bank' ? (
                <BankGlyph active={isActive} />
              ) : (
                <Icon name={isActive ? icon.active : icon.inactive} className={styles.tabIcon} />
              )}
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
