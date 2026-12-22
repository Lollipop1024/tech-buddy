/**
 * 搜索相关性排序：让最匹配的条目排在前面。
 *
 * 背景：searchEntries 用 includes 在「标题 + 摘要 + 章节 + 标签」拼接串上做子串匹配，
 * 命中集合合理，但没有任何排序——搜 `jdk` 时标题就是 JDK 新特性的条目，
 * 和答案正文里顺带提到「JDK 8+」的 HashMap 混在一起、按目录原始顺序展示，
 * 用户看到的是「搜出无关内容」。
 *
 * 本模块只负责「排序」，不改变匹配集合：
 * - 匹配仍由 searchEntries 的 haystack.includes 决定；
 * - 这里对各字段独立 includes 加权求和，分数只用于排序。
 * 权重设计保证「标题命中」一定高于其它字段命中的总和，
 * 让用户真正想找的（标题即关键词）排在最前。
 */
import type { KnowledgeEntry } from '../types/knowledge'

/** 字段相关性权重：标题 > 标签 > 章节 > 摘要 */
export const RELEVANCE_WEIGHT = {
  title: 100,
  tag: 30,
  sectionTitle: 20,
  summary: 10
} as const

/**
 * 计算条目对关键词的相关性分数；关键词为空时返回 0（保持目录原顺序）。
 *
 * 每个字段命中一次计入一次权重。标签字段用 some 而非逐条累加，
 * 避免一个条目的多个标签把所有非标题命中堆到超过标题权重。
 * 非标题字段命中上限 = tag(30) + sectionTitle(20) + summary(10) = 60 < title(100)。
 * @param entry - 待评分条目
 * @param key - 已 trim + toLowerCase 的关键词
 * @returns 相关性分数（非负整数）
 */
export function searchRelevanceScore(entry: KnowledgeEntry, key: string): number {
  if (!key) return 0
  let score = 0
  if (String(entry.title ?? '').toLowerCase().includes(key)) score += RELEVANCE_WEIGHT.title
  if ((entry.tags ?? []).some((tag) => String(tag ?? '').toLowerCase().includes(key))) {
    score += RELEVANCE_WEIGHT.tag
  }
  if (String(entry.sectionTitle ?? '').toLowerCase().includes(key)) score += RELEVANCE_WEIGHT.sectionTitle
  if (String(entry.summary ?? '').toLowerCase().includes(key)) score += RELEVANCE_WEIGHT.summary
  return score
}

/**
 * 按相关性降序排列；同分保持原顺序（用原始下标兜底，避免依赖 sort 的稳定性）。
 * 关键词为空时原样返回，不改变非搜索场景（如章节浏览）的顺序。
 * @param entries - 已匹配条目
 * @param key - 已 trim + toLowerCase 的关键词
 * @returns 排序后的新数组（不修改入参）
 */
export function rankByRelevance<T extends KnowledgeEntry>(entries: T[], key: string): T[] {
  if (!key) return entries
  return entries
    .map((entry, index) => ({ entry, index, score: searchRelevanceScore(entry, key) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((item) => item.entry)
}
