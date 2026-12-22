/**
 * 面试知识库领域类型（docs/data-model.md 的 TypeScript 投影）。
 * 本文件是唯一权威类型契约：只有「分类 + 知识点条目」两种内容实体，
 * 不保留任何题型、选项、判分或组卷概念。
 */
/** 站点与目录元信息；统计值由端上实时计算，不落库 */
export interface CatalogMeta {
  /** 站点标题，非空 */
  title: string
  /** 题库介绍，非空 */
  description: string
  /** 最近更新日期，YYYY-MM-DD */
  updatedAt: string
  /** 语义化版本，主版本不匹配时端上拒绝加载 */
  schemaVersion: string
}

/** 一级专题分类，对应参考页面的「专题分类」 */
export interface KnowledgeCategory {
  /** 小写短横线 ID，目录内唯一 */
  id: string
  /** 展示名称，如「Java 基础」 */
  name: string
  /** 一句话说明，可为空串 */
  summary: string
  /** 展示顺序，≥ 1 */
  order: number
  /** src/assets/images 中已登记的文件名，可为空串 */
  icon: string
}

/** 四大方向：由管理员上传时选定，是内容的主分类 */
export type DirectionId = 'frontend' | 'backend' | 'ai' | 'scenario'

/** 方向元信息 */
export interface Direction {
  id: DirectionId
  name: string
  order: number
  summary: string
  entryCount?: number
  sectionCount?: number
}

/** 考察领域/章节：由源文档标题自动解析 */
export interface KnowledgeSection {
  id: string
  directionId: DirectionId
  title: string
  order: number
  /** 原文中的备考时长，如「40-50分钟」，可为空 */
  timeBudget?: string
  /** AI 文档中的 Tier 信息，可为空 */
  tier?: string
  sourcePath?: string
  sourceHash?: string
}

/** 端上期望的代码高亮产物版本；与 scripts/lib/code-highlight.mjs 保持一致 */
export const HIGHLIGHT_RENDERER_VERSION = '1.0.0'

/** 高亮片段的单个 token：纯文本与颜色，由端上 Text 组件渲染 */
export interface HighlightToken {
  /** 原文片段，空白与换行原样保留 */
  text: string
  /** 十六进制颜色，如 #c678dd */
  color: string
}

/**
 * 构建期预生成的代码高亮片段。
 * tokens 是扁平的文本/颜色数组，端上用 Text + white-space:pre 渲染，
 * 完全保留缩进与换行；版本不符或内容异常时回退为源码 Text。
 */
export interface HighlightedBlock {
  /** 对应 answer 中第 index + 1 个围栏（含 mermaid，序号与端上 codeIndex 一致） */
  index: number
  /** 围栏声明语言或自动识别结果 */
  lang: string
  /** 扁平的高亮 token 数组 */
  tokens: HighlightToken[]
  /** 渲染器版本 */
  rendererVersion: string
}

/**
 * 端上期望的图表产物渲染器版本。
 * 与 scripts/lib/mermaid-lite.mjs 的 RENDERER_VERSION 由契约测试校验一致；
 * 版本不符时端上不使用产物，按 answer 源码展示。
 */
export const MERMAID_RENDERER_VERSION = '1.0.0'

/**
 * 构建期预渲染的 Mermaid 图表产物。
 * 只作为 answer 中 mermaid 围栏的加速展示，不替代原文；缺失或版本不符时端上回退源码代码块。
 */
export interface MermaidDiagram {
  /** 对应 answer 中第 index + 1 个 mermaid 围栏（按出现顺序） */
  index: number
  /** Mermaid 源码的稳定哈希，用于识别内容是否变化 */
  sourceHash: string
  /** URL 编码的 SVG data URI，端上直接交给 Image 展示 */
  svg: string
  /** 渲染器版本，变化时端上避免使用旧产物 */
  rendererVersion: string
  /** SVG 逻辑宽度（px），> 0 */
  width: number
  /** SVG 逻辑高度（px），> 0 */
  height: number
}

/** 知识点条目：标题 + 摘要 + 答案正文，无题型字段 */
/**
 * 内容块：条目正文的通用语义分区。
 *
 * 解析器只识别 `::: <type> {meta}` 容器标记并把正文切成块，
 * 不解释 `<type>` 的业务语义；新增内容类型只需在块类型注册表登记
 * 并提供端上渲染器即可，无需修改解析器。
 * 追问（followup）是当前唯一预约的扩展类型，语义仍是解释性 prose，
 * 不引入题型、选项、判分等概念（AGENTS.md §16.3）。
 */
export interface ContentBlock {
  /** 稳定块 ID：`${type}-${sourceLine}-${body 哈希}`，与标题改动解耦 */
  id: string
  /** 块类型标签（不透明字符串）；未知类型按 body 原文回退渲染 */
  type: string
  /** 原文起始行号（1-based），用于溯源与稳定 ID */
  sourceLine: number
  /** 类型相关元数据，由块类型注册表定义；解析器不解释其语义 */
  meta?: Record<string, string | number | boolean>
  /** 该块的受限 Markdown 原文（不含 `:::` 标记行） */
  body: string
  /**
   * 该块之前已出现的代码围栏数。
   * 端上分块渲染时，块内第 N 个代码围栏对应 highlightedBlocks[codeStartIndex + N]。
   */
  codeStartIndex: number
  /** 该块之前已出现的 Mermaid 围栏数；语义同 codeStartIndex */
  diagramStartIndex: number
}

export interface KnowledgeEntry {
  /** 目录内唯一 ID */
  id: string
  /** 必须命中 categories[].id */
  categoryId: string
  /** 问题式标题 */
  title: string
  /** 列表副标题，可为空串 */
  summary: string
  /** 受限 Markdown 答案正文，见 docs/data-model.md §4；云端骨架中为空串，正文按方向拉取后填充 */
  answer: string
  /** 通用内容块；与 answer 同属正文分片，骨架中缺省，旧数据缺失时按扁平 answer 渲染 */
  blocks?: ContentBlock[]
  /** 去重后的短标签 */
  tags: string[]
  /** 同一分类内唯一，决定「序号 + 标题」的展示顺序 */
  order: number
  /** 预计阅读分钟数，≥ 1 */
  minutes: number
  /** 更新日期，YYYY-MM-DD */
  updatedAt: string
  /** 内容来源说明，可为空串 */
  source?: string
  /** 原文内容哈希，用于追踪内容来源 */
  sourceHash?: string
  /** 主分类方向；旧数据缺失时由 categoryId 推导 */
  directionId?: DirectionId
  /** 考察领域/章节 ID */
  sectionId?: string
  /** 考察领域标题 */
  sectionTitle?: string
  /** 原文中的备考时长 */
  timeBudget?: string
  /** 参考站对齐标签；不参与主导航 */
  referenceCategoryId?: string
  /** 构建期 Mermaid 图表产物；缺失时端上按源码展示 */
  diagrams?: MermaidDiagram[]
  /** 构建期代码高亮产物；缺失时端上按源码展示 */
  highlightedBlocks?: HighlightedBlock[]
}

/**
 * 条目正文载荷：按方向分片存储的内容。
 * 与骨架分离存放，避免整包超出云函数 1MB 返回上限。
 */
export interface EntryAnswerPayload {
  /** 受限 Markdown 答案正文 */
  answer: string
  /** 通用内容块；缺失时端上按 answer 扁平渲染，保持旧数据兼容 */
  blocks?: ContentBlock[]
  /** 构建期 Mermaid 图表产物 */
  diagrams?: MermaidDiagram[]
  /** 构建期代码高亮产物 */
  highlightedBlocks?: HighlightedBlock[]
}

/** 单个方向的正文字典：entryId → 正文载荷 */
export type DirectionAnswers = Record<string, EntryAnswerPayload>

/** 整包知识目录：云端与本地种子共用同一结构 */
export interface KnowledgeCatalog {
  meta: CatalogMeta
  /** 兼容旧版视图：参考站 25 类或章节映射 */
  categories: KnowledgeCategory[]
  entries: KnowledgeEntry[]
  /** v2 主结构：四方向 */
  directions?: Direction[]
  /** v2 主结构：考察领域/章节 */
  sections?: KnowledgeSection[]
}

/** getEntries action 返回体：某方向的正文分片（仅供管理/诊断，端上禁止使用） */
export interface DirectionAnswersResult {
  directionId: DirectionId
  entries: DirectionAnswers
}

/**
 * getEntry action 返回体：单条正文载荷（端上详情页读取正文的唯一入口）。
 * entry 为 null 表示分片未发布或条目不存在，页面据此提示「正文暂未发布」。
 */
export interface EntryAnswerResult {
  directionId: DirectionId
  entryId: string
  entry: EntryAnswerPayload | null
}

/** 目录加载诊断：页面据此提示「云端 / 本地示例」 */
export interface CatalogLoadInfo {
  /** 实际生效的数据来源 */
  source: 'cloud' | 'local'
  /** 回退原因；云端正常时为 null */
  warning: string | null
}

/** 最近阅读记录，同一条目只保留最新一条 */
export interface HistoryItem {
  entryId: string
  /** Unix 毫秒 */
  readAt: number
}

/**
 * 当前阅读记录：用户离开详情页时的阅读位置快照。
 * 本项目只有「知识点条目」一种实体（AGENTS.md §16.3），不存在题型与作答状态，
 * 因此进度只描述位置：哪个条目、哪个章节、章节内第几篇、页面滚动到何处。
 */
export interface ReadingProgress {
  /** 题库标识：catalog.meta.schemaVersion + title，隔离不同题库；内容更新不改变身份 */
  catalogKey: string
  /** 用户作用域：登录后为 openid，未登录为 'local'；同设备多用户不串记录 */
  ownerKey: string
  /** 条目 ID，指向 catalog.entries[].id */
  entryId: string
  /** 条目所属方向 */
  directionId: DirectionId
  /** 所属章节 ID（等于 entry.categoryId） */
  sectionId: string
  /** 章节标题快照，目录更新后仍可辨识上下文 */
  sectionTitle: string
  /** 条目在章节内的序号，从 1 开始；无法定位时为 0 */
  position: number
  /** 章节条目总数；无法定位时为 0 */
  total: number
  /** 离开页面时的滚动位置（px），>= 0 */
  scrollTop: number
  /** 快照写入时间，Unix 毫秒 */
  updatedAt: number
}

/**
 * 本地用户态版本：与目录 schema 独立。
 * 目录版本必须保持 1.0.0，否则线上目录会被判为不兼容；用户态升到 1.1.0 才引入 dailyReads，
 * 1.2.0 引入 titleSnapshots（收藏标题快照），用于条目 ID 漂移后的自愈解析。
 */
export const USER_STATE_SCHEMA_VERSION = '1.2.0'

/**
 * 用户态可接受的 schema 版本集合（含迁移前版本）。
 * 读取时任一版本命中即可加载，避免升级后旧数据被整块丢弃。
 */
export const USER_STATE_ACCEPTED_VERSIONS = ['1.0.0', '1.1.0', '1.2.0'] as const

/**
 * 收藏标题快照：记录收藏瞬间的条目标题与所属方向。
 *
 * 用途是 ID 漂移后的自愈：条目 ID 由「方向 + 源文件名 + 章节 + 标题」派生，
 * 源文件改名或重新发布都会让 ID 变化，只存 ID 的收藏会指向不存在的条目。
 * 快照保留标题与方向，可按「方向 + 标题」在当前目录里找回同一条目。
 */
export interface FavoriteSnapshot {
  /** 条目标题快照（收藏瞬间的原文标题） */
  title: string
  /** 所属方向；缺失时按 'unknown' 处理，不参与方向匹配 */
  directionId?: DirectionId
}

/** 本地用户态：单一存储键 app:knowledge-state */
export interface UserKnowledgeState {
  schemaVersion: string
  /** 收藏的 entryId，去重，最多 500 条 */
  favorites: string[]
  /**
   * 标题快照：entryId → 条目标题快照。
   *
   * 为什么需要：条目 ID 由内容派生，源文件改名或内容重新发布都会让 ID 变化，
   * 只存 ID 的收藏会指向不存在的条目（表现为「计数有数、列表为空」）。
   * 快照让收藏在 ID 漂移后仍能按标题找回条目（见 utils/favorite-resolve.ts）。
   */
  titleSnapshots: Record<string, FavoriteSnapshot>
  /** 最近阅读，最多 100 条 */
  history: HistoryItem[]
  /**
   * 当前阅读记录，按 ownerKey + catalogKey 唯一，最多 8 条。
   * 与 history 独立：history 是「读过哪些」，这里是「读到哪里」。
   */
  readingRecords: ReadingProgress[]
  /**
   * 按本地日期聚合的阅读次数：YYYY-MM-DD → 当天打开知识点的次数。
   * 与 history 的分工：history 回答「读过哪些条目」（最多 100 条），
   * dailyReads 回答「哪天读过、读了多少次」，保留最近 180 天，用于阅读日历与连续天数。
   */
  dailyReads: Record<string, number>
  /**
   * 清空历史的 tombstone（Unix 毫秒）；0 表示从未清空。
   * 跨设备合并时以该值较新一侧的历史与日历为权威，避免被旧设备数据复活。
   */
  historyClearedAt: number
  /** Unix 毫秒 */
  updatedAt: number
}

/** 列表排序方式：按序号（参考页面默认）或按更新时间 */
export type SortMode = 'order' | 'updated'

/** 派生统计，不持久化 */
export interface CatalogStats {
  categoryCount: number
  entryCount: number
  /** categoryId → 条目数 */
  categoryCounts: Record<string, number>
  /** directionId → 条目数；旧目录没有 directions 时由条目字段推导 */
  directionCounts: Record<string, number>
  /** 章节总数；与 sections 长度一致 */
  sectionCount: number
  /** 按更新日期倒序取前 N 条 */
  recentEntries: KnowledgeEntry[]
}

/** 分类视图：分类 + 该分类下的条目 */
export interface CategoryView {
  category: KnowledgeCategory
  entries: KnowledgeEntry[]
}

/** 方向视图：四方向之一 + 其下章节与条目汇总 */
export interface DirectionView {
  direction: Direction
  sections: KnowledgeSection[]
  entries: KnowledgeEntry[]
}

/** 章节视图：章节 + 所属方向 + 该章节条目 */
export interface SectionView {
  section: KnowledgeSection
  direction: Direction | null
  entries: KnowledgeEntry[]
}
