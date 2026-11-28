/**
 * 阅读日历：把本地 dailyReads 渲染成热力格子。
 * compact 用于首页 14 天摘要，month 用于「我的」页整月视图；
 * 不引入图表库，颜色统一取主题 CSS 变量，随三主题自动切换。
 */
import { Text, View } from '@tarojs/components'
import type { CSSProperties } from 'react'
import type { CalendarDay } from '@/utils/reading-calendar'
import styles from './ReadingCalendar.module.scss'

/** 周标题：utils/reading-calendar 的月初空位按周一起始计算 */
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'] as const

export interface ReadingCalendarProps {
  /** 日历格子；month 模式下允许 null 表示非本月日期 */
  days: Array<CalendarDay | null>
  /** compact=首页摘要，month=我的页整月 */
  variant?: 'compact' | 'month'
}

/**
 * 根据当天次数换算热度点透明度；无阅读时保留浅底，便于看出整周空白。
 * @param count - 当天打开次数
 * @returns 内联样式
 */
function heatStyle(count: number): CSSProperties {
  return { opacity: count <= 0 ? 0.12 : Math.min(1, 0.32 + count * 0.18) }
}

/** 阅读日历组件：无交互的纯展示，避免与历史列表的点击语义冲突 */
export default function ReadingCalendar({ days, variant = 'compact' }: ReadingCalendarProps) {
  const isMonth = variant === 'month'
  return (
    <View className={`${styles.calendar} ${isMonth ? styles.month : styles.compact}`}>
      {isMonth ? (
        <View className={styles.weekRow}>
          {WEEKDAYS.map((day) => (
            <Text key={day} className={styles.weekLabel}>{day}</Text>
          ))}
        </View>
      ) : null}
      <View className={styles.grid}>
        {days.map((day, index) =>
          day === null ? (
            <View key={`blank-${index}`} className={styles.blank} />
          ) : (
            <View key={day.key} className={`${styles.cell}${day.isToday ? ` ${styles.today}` : ''}`}>
              <Text className={styles.label}>{day.label}</Text>
              <View className={styles.dot} style={heatStyle(day.count)} />
            </View>
          )
        )}
      </View>
    </View>
  )
}
