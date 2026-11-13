/**
 * 题库与分类业务逻辑（docs/data-model.md §2 / §3 / §7）。
 *
 * 全部为纯函数：输入 BundleIndex + 查询条件，输出派生视图，不读写存储、不产生副作用。
 * 对应追溯矩阵：Category/Topic/BankUnit → logic/catalog.ts → hooks。
 */
import type {
  BankOverview,
  BankUnit,
  BundleIndex,
  Category,
  CategoryKey,
  Difficulty,
  Topic
} from '@/types'

/** 分类树节点：一级分类 + 其下动态二级分类 */
export interface CategoryTreeNode {
  category: Category
  topics: Topic[]
  /** 该一级分类下的保真题目数 */
  unitCount: number
}

/** 题库检索条件 */
export interface BankQuery {
  categoryKey?: CategoryKey
  topicId?: string
  difficulty?: Difficulty
  /** 标题 / 标签 / 题干模糊匹配 */
  keyword?: string
}

/**
 * 构建分类树（一级 4 类固定，二级动态、按 partOrder 升序）。
 * @param index - Bundle 索引
 * @returns 按 category.order 排序的分类树
 */
export function buildCategoryTree(index: BundleIndex): CategoryTreeNode[] {
  const topicsByCategory = new Map<CategoryKey, Topic[]>()
  for (const topic of index.bundle.topics) {
    const list = topicsByCategory.get(topic.categoryKey)
    if (list) list.push(topic)
    else topicsByCategory.set(topic.categoryKey, [topic])
  }
  return index.bundle.categories
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((category) => {
      const topics = (topicsByCategory.get(category.key) ?? []).slice().sort((a, b) => a.partOrder - b.partOrder)
      const unitCount = (index.bankByCategoryKey.get(category.key) ?? []).length
      return { category, topics, unitCount }
    })
}

/**
 * 判断一条保真题是否为「仅阅读」场景题。
 * 场景题（categoryKey==='scenario'）原样保留在 bank 中，仅供用户浏览记忆，
 * 不提供作答入口、不计入答题进度与统计、不参与评分。
 * 调用方据此决定是否展示「去练习」入口、是否纳入练习候选池。
 * @param unit - 保真题单元
 * @returns true 表示仅阅读（场景题）
 */
export function isBankUnitReadonly(unit: BankUnit): boolean {
  return unit.categoryKey === 'scenario'
}

/**
 * 题库概览统计：供题库页副标题「共 N 道面试题 · M 个方向」动态展示（D4）。
 * @param index - Bundle 索引
 * @returns 题目总数、可作答数、仅阅读数、二级分类总数、各一级分类题数
 */
export function getBankOverview(index: BundleIndex): BankOverview {
  const categoryCounts: Record<CategoryKey, number> = {
    frontend: 0,
    backend: 0,
    ai: 0,
    scenario: 0
  }
  let practiceCount = 0
  for (const unit of index.bundle.bank) {
    categoryCounts[unit.categoryKey] += 1
    // 场景题仅供阅读，不计入可作答题目数（practiceCount 用于「待练习进度」等统计）
    if (unit.categoryKey !== 'scenario') practiceCount += 1
  }
  return {
    totalUnits: index.bundle.bank.length,
    totalTopics: index.bundle.topics.length,
    practiceCount,
    readCount: index.bundle.bank.length - practiceCount,
    categoryCounts
  }
}

/**
 * 按条件检索保真题库条目。
 * @param index - Bundle 索引
 * @param query - 分类/主题/难度/关键词条件，均可省略
 * @returns 按原文 order 升序的结果数组（新数组，不改动索引）
 */
export function queryBankUnits(index: BundleIndex, query: BankQuery = {}): BankUnit[] {
  let pool: BankUnit[]
  if (query.topicId) {
    pool = index.bankByTopicId.get(query.topicId) ?? []
  } else if (query.categoryKey) {
    pool = index.bankByCategoryKey.get(query.categoryKey) ?? []
  } else {
    pool = index.bundle.bank
  }
  const keyword = query.keyword?.trim().toLowerCase() ?? ''
  return pool
    .filter((unit) => {
      if (query.difficulty && unit.difficulty !== query.difficulty) return false
      if (query.categoryKey && unit.categoryKey !== query.categoryKey) return false
      if (!keyword) return true
      const haystack = `${unit.title} ${unit.stem} ${unit.tags.join(' ')}`.toLowerCase()
      return haystack.includes(keyword)
    })
    .slice()
    .sort((a, b) => a.order - b.order)
}

/**
 * 按 unitId 取单条保真题详情。
 * @param index - Bundle 索引
 * @param unitId - 题目 ID
 * @returns 题目或 null（不存在时返回 null，不抛异常）
 */
export function getBankUnit(index: BundleIndex, unitId: string): BankUnit | null {
  return index.bankByUnitId.get(unitId) ?? null
}

/**
 * 取该单元的关联练习选择题（B 数据集），用于题库卡片展示派生题型标签。
 * @param index - Bundle 索引
 * @param unitId - 题目 ID
 * @returns 选择题或 null（LLM 判定不可出题时为 null）
 */
export function getRelatedQuiz(index: BundleIndex, unitId: string) {
  return index.quizByUnitId.get(unitId) ?? null
}

/**
 * 按分组聚合条目（父子编号题：父编号既是独立题目也是子题分组标题）。
 * @param units - 已检索的条目
 * @returns `{ group, units }[]`，未分组项 group 为 null
 */
export function groupBankUnits(units: BankUnit[]): Array<{ group: string | null; units: BankUnit[] }> {
  const result: Array<{ group: string | null; units: BankUnit[] }> = []
  const byGroup = new Map<string, number>()
  for (const unit of units) {
    if (unit.group === null) {
      result.push({ group: null, units: [unit] })
      continue
    }
    const at = byGroup.get(unit.group)
    if (at === undefined) {
      byGroup.set(unit.group, result.length)
      result.push({ group: unit.group, units: [unit] })
    } else {
      result[at].units.push(unit)
    }
  }
  return result
}
