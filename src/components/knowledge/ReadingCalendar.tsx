/**
 * 阅读日历：把本地 dailyReads 渲染成热力格子。
 * compact 用于首页 14 天摘要，month 用于「我的」页整月视图；
 * 不引入图表库，颜色统一取主题 CSS 变量，随六套主题自动切换。
 *
 * 视觉语义：今天=时间定位（粗体+浅底+描边），有阅读=数据强度（三档热力），
 * 未来日期=无效范围（弱化且不渲染热力条），周末=日历维度（仅整月视图标注）。
 */
import { Text, View } from '@tarojs/components'
import type { CalendarDay } from '@/utils/reading-calendar'
import styles from './ReadingCalendar.module.scss'

/** 周标题：utils/reading-calendar 的月初空位按周一起始计算 */
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'] as const

/** 周末在周一起始数组中的列索引，仅用于整月视图 */
const WEEKEND_COLUMNS: readonly number[] = [5, 6]

export interface ReadingCalendarProps {
  /** 日历格子；month 模式下允许 null 表示非本月日期 */
  days: Array<CalendarDay | null>
  /** compact=首页摘要，month=我的页整月 */
  variant?: 'compact' | 'month'
}

/**
 * 把当天阅读次数映射为三档离散热力，取代原先的连续透明度。
 * 阈值按“偶尔/经常/高频”划分，避免相邻日期只差 0.18 透明度却难以分辨。
 * @param count - 当天打开次数，非正数视为未阅读
 * @returns 对应热力样式类名
 */
function heatClass(count: number): string {
  if (count <= 0) return styles.heat0
  if (count <= 2) return styles.heat1
  if (count <= 5) return styles.heat2
  return styles.heat3
}

/**
 * 阅读日历组件：无交互的纯展示，避免与历史列表的点击语义冲突。
 * @param props.days - 由 buildRecentDays / buildMonthDays 生成的日期格子
 * @param props.variant - compact 摘要或 month 整月，默认 compact
 */
export default function ReadingCalendar({ days, variant = 'compact' }: ReadingCalendarProps) {
  const isMonth = variant === 'month'
  // 未来日期用日期键比较即可（YYYY-MM-DD 字典序等于时间序），无需引入系统时间依赖
  const todayKey = days.find((day) => day?.isToday)?.key

  return (
    <View className={`${styles.calendar} ${isMonth ? styles.month : styles.compact}`}>
      {isMonth ? (
        <View className={styles.weekRow}>
          {WEEKDAYS.map((day, index) => (
            <Text
              key={day}
              className={`${styles.weekLabel}${WEEKEND_COLUMNS.includes(index) ? ` ${styles.weekLabelWeekend}` : ''}`}
            >
              {day}
            </Text>
          ))}
        </View>
      ) : null}

      <View className={styles.grid}>
        {days.map((day, index) => {
          if (day === null) {
            return <View key={`blank-${index}`} className={styles.blank} />
          }

          const isFuture = isMonth && todayKey !== undefined && day.key > todayKey
          const isWeekend = isMonth && WEEKEND_COLUMNS.includes(index)
          const tone = day.isToday
            ? styles.todayLabel
            : isFuture
              ? styles.futureLabel
              : day.count > 0
                ? styles.activeLabel
                : styles.idleLabel

          return (
            <View
              key={day.key}
              className={`${styles.cell}${day.isToday ? ` ${styles.today}` : ''}${isWeekend ? ` ${styles.weekend}` : ''}`}
            >
              <Text className={`${styles.label} ${tone}`}>{day.label}</Text>
              {isFuture ? null : <View className={`${styles.dot} ${heatClass(day.count)}`} />}
            </View>
          )
        })}
      </View>

      {isMonth ? (
        <View className={styles.legend}>
          <Text className={styles.legendText}>阅读频次</Text>
          <View className={`${styles.legendDot} ${styles.heat1}`} />
          <View className={`${styles.legendDot} ${styles.heat2}`} />
          <View className={`${styles.legendDot} ${styles.heat3}`} />
        </View>
      ) : null}
    </View>
  )
}
