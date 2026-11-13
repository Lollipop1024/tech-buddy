// 数据模型类型投影（v1.0）——唯一事实源为 docs/data-model.md。
// 注意：Difficulty 复用 ./domain 的既有定义（管理台旧契约仍在使用），
// 本文件只 import 不 re-export，避免 types/index.ts 的 export * 产生重名冲突。
import type { Difficulty } from './domain'

/** 一级分类键：固定 4 类，不可扩展（docs/data-model.md §2.1） */
export type CategoryKey = 'frontend' | 'backend' | 'ai' | 'scenario'

/** 题型：单选 / 多选 / 判断（v2 口径，判断题保留） */
export type QuizKind = 'single' | 'multiple' | 'judge'

/** 富内容块类型，决定端上渲染组件 */
export type BlockKind = 'text' | 'code' | 'table' | 'image' | 'chart' | 'math' | 'footnote' | 'unknown'

/** 干扰项生成策略枚举 */
export type DistractorStrategy = '同源概念' | '反向' | '数值微调' | '常见误区'

/** 生成置信度 */
export type Confidence = 'high' | 'medium' | 'low'

/**
 * 选项来源：单选/多选的正确项逐字引用原文，干扰项由 LLM 生成。
 * 判断题例外见 docs/data-model.md §4.4：两选项为「正确/错误」规范化标签，允许 llm。
 */
export type OptionOrigin = 'source' | 'llm'

/** 收藏目标类型（多态，二选一） */
export type FavoriteTargetType = 'quiz' | 'bank'

/** 练习会话模式 */
export type SessionMode = 'free' | 'single' | 'multiple' | 'judge' | 'wrong'

/** 原文行号区间，用于人工复核与溯源 */
export interface SourceRange {
  /** 起始行，≥ 1 */
  startLine: number
  /** 结束行，≥ startLine */
  endLine: number
}

/** Bundle 计数，各项为非负整数且与对应数组长度一致 */
export interface BundleCounts {
  units: number
  quiz: number
  skipped: number
  dropped: number
  media: number
  topics: number
}

/** LLM 生成元信息，便于复现与回溯 */
export interface GeneratorInfo {
  model: string
  promptVersion: string
  /** 取值 [0, 2] */
  temperature: number
  seed?: number
}

/** 被 LLM 判定为不可出题的单元（unitId 必须命中 bank） */
export interface SkippedUnit {
  unitId: string
  reason: string
}

/** 一级分类（固定 4 类） */
export interface Category {
  key: CategoryKey
  name: string
  /** 1–4 整数 */
  order: number
}

/** 二级分类：由文档大纲「# 第N部分」动态解析 */
export interface Topic {
  id: string
  name: string
  categoryKey: CategoryKey
  /** ≥ 1 整数，docId 内唯一 */
  partOrder: number
  docId: string
}

/** 高倍图变体（宽高 ≥ 原图） */
export interface MediaVariant {
  path: string
  width: number
  height: number
}

/** 媒体资产：原始分辨率不压缩，端上按 DPR 选变体 */
export interface MediaAsset {
  assetId: string
  path: string
  mime: string
  /** 原始像素，≥ 1 */
  width: number
  /** 原始像素，≥ 1 */
  height: number
  bytes: number
  variants?: Partial<Record<'2x' | '3x', MediaVariant>>
  /** 原始外链，仅审计用，端上禁止直接消费 */
  sourceUrl?: string
}

/** 内容块公共字段：raw 为逐字原文，是保真核心 */
export interface BlockBase {
  blockId: string
  kind: BlockKind
  /** ≥ 0 整数，块内严格递增 */
  order: number
  raw: string
  /** 原文切片 SHA-256 */
  hash: string
}

/** 普通段落 / 列表 / 引用 */
export interface TextBlock extends BlockBase {
  kind: 'text'
  text: string
  listLevel?: number
  quote?: boolean
}

/** 代码块：逐字保留缩进与空行，端上不折行 */
export interface CodeBlock extends BlockBase {
  kind: 'code'
  lang: string | null
  code: string
  fence: '```' | '~~~'
  lineCount: number
}

/** 表格：各行列数一致，受控渲染 */
export interface TableBlock extends BlockBase {
  kind: 'table'
  rows: string[][]
  align: Array<'left' | 'center' | 'right' | null>
  hasHeader: boolean
}

/** 图片块：assetId 必须命中 media[] */
export interface ImageBlock extends BlockBase {
  kind: 'image'
  assetId: string
  alt: string
  width: number
  height: number
  mime: string
  variants?: Partial<Record<'2x' | '3x', MediaVariant>>
  caption?: string
}

/** 图表块：由解析器离线预渲染为高清图 */
export interface ChartBlock extends BlockBase {
  kind: 'chart'
  syntax: 'mermaid' | 'plantuml' | 'svg' | 'other'
  source: string
  assetId: string
  width: number
  height: number
  caption?: string
}

/** 未知 / 公式 / 脚注块：仅保留原文，端上降级为纯文本 */
export interface FallbackBlock extends BlockBase {
  kind: 'math' | 'footnote' | 'unknown'
}

/** 内容块判别联合，按 kind 收窄（禁止 any） */
export type ContentBlock = TextBlock | CodeBlock | TableBlock | ImageBlock | ChartBlock | FallbackBlock

/** A 数据集：保真题库条目（阅读用，不带题型） */
export interface BankUnit {
  unitId: string
  docId: string
  topicId: string
  categoryKey: CategoryKey
  /** ≥ 1 整数，docId 内唯一 */
  order: number
  /** 父编号分组标题；父编号本身仍是独立题目 */
  group: string | null
  title: string
  stem: string
  answer: string
  analysis: string
  blocks: ContentBlock[]
  tags: string[]
  difficulty: Difficulty
  sourceHash: string
  sourceRange: SourceRange
}

/** B 数据集选项 */
export interface QuizOption {
  /** 'A'–'Z'，题内唯一且连续 */
  key: string
  text: string
  origin: OptionOrigin
  /**
   * 单选/多选：origin='source' 时非 null；判断题：正确项非 null。
   * 指向 bank.answer/analysis 的块 ID 或子串偏移（§4.4 判断题例外）。
   */
  sourceRef: string | null
}

/** 生成追溯信息 */
export interface GenerationMeta {
  method: 'llm'
  model: string
  promptVersion: string
  seed: number | null
  /** 题型判定依据，可审计 */
  typeReason: string
  distractorStrategy: DistractorStrategy[]
  confidence: Confidence
}

/** B 数据集：练习选择题（做题用，不带富原文） */
export interface QuizItem {
  /** = unitId，与 A 1:1 关联 */
  id: string
  unitId: string
  topicId: string
  categoryKey: CategoryKey
  kind: QuizKind
  stem: string
  options: QuizOption[]
  /** 判分唯一依据；元素必须命中 options[].key */
  answerKeys: string[]
  analysis?: string
  difficulty: Difficulty
  tags: string[]
  generation: GenerationMeta
}

/**
 * Bundle 根对象（交付清单 + 双数据集），docs/data-model.md §1.1。
 * 别名 Bundle 供语义化使用；两者为同一结构。
 */
export interface BundleManifest {
  /** 语义化版本，主版本不匹配时端上拒绝渲染 */
  schemaVersion: string
  docId: string
  sourceFile: string
  sourceHash: string
  parserVersion: string
  generatedAt: string
  counts: BundleCounts
  mediaBase: string
  generator?: GeneratorInfo
  categories: Category[]
  topics: Topic[]
  media: MediaAsset[]
  bank: BankUnit[]
  quiz: QuizItem[]
  skipped: SkippedUnit[]
}

/** Bundle 语义别名 */
export type Bundle = BundleManifest

/**
 * 内存索引：由存储访问层构建、业务逻辑层消费（docs/data-model.md §10）。
 * 放在类型层可保证业务层不反向依赖访问层实现；所有映射均为只读语义。
 */
export interface BundleIndex {
  bundle: Bundle
  bankByUnitId: Map<string, BankUnit>
  quizByUnitId: Map<string, QuizItem>
  topicById: Map<string, Topic>
  categoryByKey: Map<CategoryKey, Category>
  mediaByAssetId: Map<string, MediaAsset>
  blockByBlockId: Map<string, ContentBlock>
  bankByTopicId: Map<string, BankUnit[]>
  quizByTopicId: Map<string, QuizItem[]>
  bankByCategoryKey: Map<CategoryKey, BankUnit[]>
  quizByCategoryKey: Map<CategoryKey, QuizItem[]>
}

/** 全局练习配置（管理台设置，两项独立） */
export interface PracticeConfig {
  /** 1–60 整数，首页每日刷题条数 */
  dailyQuizCount: number
  /** 1–60 整数，小试牛刀开始练习条数 */
  sessionQuizCount: number
  /** 固定 true：每日卷当日可复现 */
  dailyFixed: boolean
  updatedAt: number
}

/** 多态收藏，(targetType, targetId) 组合唯一 */
export interface Favorite {
  targetType: FavoriteTargetType
  targetId: string
  topicId?: string
  createdAt: number
}

/** 打卡状态 */
export interface CheckinState {
  /** ≥ 0 整数 */
  streakDays: number
  lastActiveDate: string | null
  activeDates: string[]
}

/** 抽题过滤条件 */
export interface SessionFilters {
  categoryKey?: CategoryKey
  topicId?: string
  difficulty?: Difficulty
  kind?: QuizKind
  /** ≥ 1 整数 */
  count: number
}

/** 作答记录 */
export interface AnswerRecord {
  quizId: string
  selectedKeys: string[]
  correct: boolean
  answeredAt: number
}

/** 每日卷：当日固定可复现 */
export interface DailyQuiz {
  /** YYYY-MM-DD */
  date: string
  quizIds: string[]
  /** 生成时配置快照，避免中途改配置导致题集漂移 */
  configSnapshot: PracticeConfig
  createdAt: number
}

/** 小试牛刀即时练习会话 */
export interface PracticeSession {
  sessionId: string
  mode: SessionMode
  filters: SessionFilters
  quizIds: string[]
  /** 0 ≤ currentIndex < quizIds.length */
  currentIndex: number
  answers: AnswerRecord[]
  startedAt: number
}

/** 用户态聚合根：单一本地存储键 app:user-state */
export interface UserState {
  schemaVersion: string
  config: PracticeConfig
  favorites: Favorite[]
  /** 最多保留最近 50 条 */
  sessions: PracticeSession[]
  /** 最多保留最近 7 天 */
  dailyQuizzes: DailyQuiz[]
  checkin: CheckinState
}

/** 方向掌握度（派生，不持久化） */
export interface MasteryStat {
  categoryKey: CategoryKey
  total: number
  mastered: number
  /** 0–100 */
  percent: number
}

/** 题库概览（派生）：供副标题动态展示 */
export interface BankOverview {
  totalUnits: number
  totalTopics: number
  /**
   * 可作答题目数：bank 中非场景题单元。
   * 场景题（categoryKey==='scenario'）原样保留、仅供阅读，不计入练习与统计，故从此数扣除。
   */
  practiceCount: number
  /** 仅阅读题目数：bank 中 categoryKey==='scenario' 的场景题，仅供浏览记忆，不提供作答入口 */
  readCount: number
  categoryCounts: Record<CategoryKey, number>
}

/** 最近练习记录（派生） */
export interface PracticeRecordView {
  sessionId: string
  title: string
  /** 0–100 */
  score: number
  time: string
}

/** 待复习错题（派生） */
export interface WrongItemView {
  quizId: string
  stem: string
  /** ≥ 1 */
  wrongCount: number
}

/**
 * 首页概览派生数值（docs/data-model.md §7.1）。
 * 由 buildHomeDashboard 一次算出，页面不得自行拼接，避免静态文案与管理台配置脱节。
 */
export interface HomeOverviewStats {
  /** 当日已完成题数，0 ≤ todayDone ≤ todayTotal */
  todayDone: number
  /** 当日目标题数，来自 config.dailyQuizCount */
  todayTotal: number
  /** 完成百分比 0–100 */
  todayPercent: number
  /** 连续打卡天数 */
  streakDays: number
  /** 累计作答题数 */
  totalAnswered: number
  /** 历史正确率 0–100 */
  accuracy: number
  /** 二级分类总数 */
  weekTopics: number
}

/** 首页 v1.2 聚合数据源（派生） */
export interface HomeDashboard {
  overview: BankOverview
  todayRead: BankUnit | null
  mastery: MasteryStat[]
  recentRecords: PracticeRecordView[]
  wrongItems: WrongItemView[]
  dueCount: number
  /** 概览与快捷入口的全部数值 */
  stats: HomeOverviewStats
}
