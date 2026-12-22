/**
 * 首页「今日推荐 / 回头看看」的纯计算逻辑。
 *
 * 设计约束：只使用目录条目与本地阅读历史，不新增题型、作答或任务概念；
 * 选条按日期键确定性取模，同一天多次打开结果稳定，「换一篇」通过显式 offset 触发。
 * 展示文案由调用方用 services/knowledge 的 displayTitle / displaySummary 清洗，
 * 本文件不解析答案正文，避免把原文表格与答案内容直接暴露到首页。
 */
import type { HistoryItem, KnowledgeCatalog, KnowledgeEntry } from '@/types/knowledge'

/** 30 天的回顾窗口：早于该时间读过且未收藏的条目才进入「回头看看」 */
const REVIEW_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

/**
 * 稳定的字符串哈希（FNV-1a 简化版），用于把日期映射到条目下标。
 * @param value - 输入串，通常是「日期键#换一篇次数」
 * @returns 非负整数
 */
function hashString(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return Math.abs(hash)
}

/**
 * 选出当天推荐条目：优先未读，读完全部后回退到全库；按 id 排序保证结果稳定。
 * @param catalog - 当前生效目录
 * @param history - 本地阅读历史
 * @param dateKey - 本地日期键 YYYY-MM-DD
 * @param offset - 用户点「换一篇」的次数，默认 0
 * @returns 推荐条目；目录为空时返回 null
 */
export function pickDailyEntry(
  catalog: KnowledgeCatalog | null,
  history: HistoryItem[],
  dateKey: string,
  offset = 0
): KnowledgeEntry | null {
  if (!catalog || catalog.entries.length === 0) return null
  const readIds = new Set(history.map((item) => item.entryId))
  const unread = catalog.entries.filter((entry) => !readIds.has(entry.id))
  const pool = (unread.length > 0 ? unread : catalog.entries).slice().sort((left, right) =>
    left.id.localeCompare(right.id)
  )
  return pool[hashString(`${dateKey}#${offset}`) % pool.length]
}

/**
 * 挑出值得回看的条目：30 天前读过、且尚未收藏，按阅读时间从旧到新取前 N 条。
 * 这只是历史条目的重新呈现，不是错题本或复习任务。
 *
 * 收藏口径传入的是「解析后的收藏条目」而非裸 ID 列表：条目 ID 漂移后，
 * 只按 ID 判断会把已收藏的条目误判为未收藏，从而重复推荐。
 * @param catalog - 当前生效目录
 * @param history - 本地阅读历史
 * @param favorites - 已收藏的条目（解析后，与收藏页同源）
 * @param now - 基准时间
 * @param limit - 最多返回条数，默认 3
 * @returns 可展示的条目数组
 */
export function pickReviewEntries(
  catalog: KnowledgeCatalog | null,
  history: HistoryItem[],
  favorites: KnowledgeEntry[],
  now: number,
  limit = 3
): KnowledgeEntry[] {
  if (!catalog || limit <= 0) return []
  const cutoff = now - REVIEW_WINDOW_MS
  const byId = new Map(catalog.entries.map((entry) => [entry.id, entry]))
  const favoriteIds = new Set(favorites.map((entry) => entry.id))
  const seen = new Set<string>()
  const result: KnowledgeEntry[] = []
  const candidates = history
    .filter((item) => item.readAt <= cutoff && !favoriteIds.has(item.entryId))
    .sort((left, right) => left.readAt - right.readAt)
  for (const item of candidates) {
    if (seen.has(item.entryId)) continue
    const entry = byId.get(item.entryId)
    if (!entry) continue
    seen.add(item.entryId)
    result.push(entry)
    if (result.length >= limit) break
  }
  return result
}
