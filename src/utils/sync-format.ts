/**
 * 同步状态展示用的时间格式化纯函数。
 * 为什么独立成 utils：格式化不依赖 Taro/云端，便于在 Node 测试中覆盖边界值。
 */

/** 相对时间的分档阈值（毫秒） */
const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/**
 * 把时间戳格式化为相对当前时刻的中文描述。
 * @param timestamp - Unix 毫秒；null / 0 / 非法值返回空串
 * @param now - 参照的当前时间（Unix 毫秒），便于测试固定
 * @returns 形如「刚刚」「5 分钟前」「3 小时前」「2 天前」的文案
 */
export function formatRelativeTime(timestamp: number | null, now: number = Date.now()): string {
  if (!timestamp || !Number.isFinite(timestamp) || timestamp <= 0) return ''
  const diff = Math.max(0, now - timestamp)
  if (diff < MINUTE) return '刚刚'
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)} 分钟前`
  if (diff < DAY) return `${Math.floor(diff / HOUR)} 小时前`
  return `${Math.floor(diff / DAY)} 天前`
}

/**
 * 把未来时刻格式化为「约 X 后」的中文描述，用于下次自动同步时间。
 * @param timestamp - Unix 毫秒；null / 非法值返回空串
 * @param now - 参照的当前时间（Unix 毫秒），便于测试固定
 * @returns 形如「约 45 分钟后」「约 5 小时后」「约 1 天后」的文案
 */
export function formatUntilTime(timestamp: number | null, now: number = Date.now()): string {
  if (!timestamp || !Number.isFinite(timestamp) || timestamp <= 0) return ''
  const diff = Math.max(0, timestamp - now)
  if (diff < MINUTE) return '即将同步'
  if (diff < HOUR) return `约 ${Math.ceil(diff / MINUTE)} 分钟后`
  if (diff < DAY) return `约 ${Math.ceil(diff / HOUR)} 小时后`
  return `约 ${Math.ceil(diff / DAY)} 天后`
}
