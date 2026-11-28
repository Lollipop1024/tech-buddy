/**
 * 阅读日历纯函数：统一本地时区日期键、日历格子构造、连续天数与旧数据迁移。
 *
 * 为什么不用 toISOString：微信用户主要在 UTC+8，UTC 日期键会把早上 8 点前的阅读
 * 算到前一天，导致「今日已读」和日历格子错位。这里一律用本地 getFullYear/getMonth/getDate。
 * 本文件只做纯计算，不读写存储，便于 tests/reading-calendar.test.mjs 以文本契约守护。
 */
import type { HistoryItem } from '@/types/knowledge'

/** 日历保留天数上限：180 天约 3KB，足够覆盖半年内的阅读节奏 */
export const MAX_DAILY_READ_DAYS = 180

/** 日期格式闸门：只接受 YYYY-MM-DD */
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** 单日计数上限：防止异常数据撑爆本地存储 */
const MAX_COUNT_PER_DAY = 9999

/** 日历格子：key 用于匹配，label 用于展示，count 决定热度深浅 */
export interface CalendarDay {
  /** 本地日期键，YYYY-MM-DD */
  key: string
  /** 展示文案，如「11/27」 */
  label: string
  /** 当天打开知识点的次数，0 表示未读 */
  count: number
  /** 是否为今天 */
  isToday: boolean
}

/**
 * 把时间戳转换为本地时区的日期键。
 * @param timestamp - Unix 毫秒或 Date；不传时取当前时间
 * @returns YYYY-MM-DD 本地日期键
 */
export function localDateKey(timestamp: number | Date = Date.now()): string {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * 把日期键格式化为带星期的中文短句，供首页问候卡展示。
 * @param timestamp - Unix 毫秒
 * @returns 如「2026年11月27日 · 星期五」
 */
export function formatDateLabel(timestamp: number): string {
  const date = new Date(timestamp)
  const weekdays = ['日', '一', '二', '三', '四', '五', '六']
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 · 星期${weekdays[date.getDay()]}`
}

/**
 * 从某一天向前构造连续 N 天的日历格子（含今天）。
 * @param dailyReads - 日期键 → 当日阅读次数
 * @param dayCount - 天数，≤ 0 时返回空数组
 * @param now - 基准时间，默认当前；测试可传入固定值
 * @returns 由旧到新的格子数组
 */
export function buildRecentDays(
  dailyReads: Record<string, number>,
  dayCount: number,
  now: number = Date.now()
): CalendarDay[] {
  if (dayCount <= 0) return []
  const base = new Date(now)
  const todayKey = localDateKey(base)
  const result: CalendarDay[] = []
  for (let offset = dayCount - 1; offset >= 0; offset -= 1) {
    const date = new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset)
    const key = localDateKey(date)
    result.push({
      key,
      label: `${date.getMonth() + 1}/${date.getDate()}`,
      count: dailyReads[key] ?? 0,
      isToday: key === todayKey
    })
  }
  return result
}

/**
 * 构造整月日历格子；周一为一周起始，月初空位用 null 占位。
 * @param dailyReads - 日期键 → 当日阅读次数
 * @param year - 年份，如 2026
 * @param monthIndex - 月份索引，0 表示一月
 * @param now - 基准时间，用于标记今天
 * @returns 长度可被 7 整除的格子数组，null 表示非本月日期
 */
export function buildMonthDays(
  dailyReads: Record<string, number>,
  year: number,
  monthIndex: number,
  now: number = Date.now()
): Array<CalendarDay | null> {
  const todayKey = localDateKey(now)
  const leadingBlanks = (new Date(year, monthIndex, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  const cells: Array<CalendarDay | null> = Array.from({ length: leadingBlanks }, () => null)
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, monthIndex, day)
    const key = localDateKey(date)
    cells.push({
      key,
      label: String(day),
      count: dailyReads[key] ?? 0,
      isToday: key === todayKey
    })
  }
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}

/**
 * 计算连续阅读天数：今天未读时从昨天起算，避免「今天还没看就断签」的误导。
 * @param dailyReads - 日期键 → 当日阅读次数
 * @param now - 基准时间，默认当前
 * @returns 连续天数，最长不超过 MAX_DAILY_READ_DAYS
 */
export function calcStreak(dailyReads: Record<string, number>, now: number = Date.now()): number {
  const base = new Date(now)
  const todayKey = localDateKey(base)
  let offset = (dailyReads[todayKey] ?? 0) > 0 ? 0 : 1
  let streak = 0
  while (streak < MAX_DAILY_READ_DAYS) {
    const date = new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset)
    if ((dailyReads[localDateKey(date)] ?? 0) <= 0) break
    streak += 1
    offset += 1
  }
  return streak
}

/**
 * 统计最近 N 天内有阅读记录的天数，比连续天数更能反映长期节奏。
 * @param dailyReads - 日期键 → 当日阅读次数
 * @param dayCount - 统计窗口天数
 * @param now - 基准时间，默认当前
 * @returns 活跃天数
 */
export function countActiveDays(
  dailyReads: Record<string, number>,
  dayCount: number,
  now: number = Date.now()
): number {
  return buildRecentDays(dailyReads, dayCount, now).filter((day) => day.count > 0).length
}

/**
 * 归一化并裁剪阅读计数：拒绝非法日期键与非正整数，只保留最近 180 天。
 * @param raw - 来自本地存储的未知数据
 * @param now - 基准时间，用于裁剪过期日期，默认当前
 * @returns 合法且已裁剪的日期键 → 次数映射
 */
export function normalizeDailyReads(
  raw: unknown,
  now: number = Date.now()
): Record<string, number> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  const entries = Object.entries(raw as Record<string, unknown>).filter(
    (entry): entry is [string, number] =>
      DATE_KEY_PATTERN.test(entry[0]) &&
      typeof entry[1] === 'number' &&
      Number.isInteger(entry[1]) &&
      entry[1] > 0
  )
  entries.sort((left, right) => right[0].localeCompare(left[0]))
  const cutoff = localDateKey(new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate() - MAX_DAILY_READ_DAYS + 1))
  const result: Record<string, number> = {}
  for (const [key, value] of entries.slice(0, MAX_DAILY_READ_DAYS)) {
    if (key < cutoff) continue
    result[key] = Math.min(value, MAX_COUNT_PER_DAY)
  }
  return result
}

/**
 * 从旧版 history 回填阅读计数：每个 history 条目记一次，仅在 schema 升级时调用。
 * @param history - 旧版阅读历史（同一条目只保留最新时间）
 * @param now - 基准时间，默认当前
 * @returns 回填后的日期键 → 次数映射
 */
export function migrateDailyReadsFromHistory(
  history: HistoryItem[],
  now: number = Date.now()
): Record<string, number> {
  const migrated: Record<string, number> = {}
  for (const item of history) {
    if (!Number.isFinite(item.readAt) || item.readAt <= 0) continue
    const key = localDateKey(item.readAt)
    migrated[key] = (migrated[key] ?? 0) + 1
  }
  return normalizeDailyReads(migrated, now)
}
