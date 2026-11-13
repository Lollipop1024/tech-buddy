// 核心数据契约（与 tech-buddy docs/data-model.md §3 / 端上 src/types/model.ts 对齐）
// 跨端共享单一源码，避免小程序 / admin-tool / 云函数各维护一份导致漂移。

export type CategoryKey = 'frontend' | 'backend' | 'ai' | 'scenario'
export type Difficulty = 'easy' | 'medium' | 'hard'
export type QuizKind = 'single' | 'multiple' | 'judge' | 'essay'
export type BlockKind = 'text' | 'code' | 'table' | 'image' | 'chart' | 'math' | 'footnote' | 'unknown'
export type OptionOrigin = 'source' | 'llm'

export interface Category {
  key: CategoryKey
  name: string
  order: number
}

export interface Topic {
  id: string
  name: string
  categoryKey: CategoryKey
  partOrder: number
  docId: string
}

export interface TextBlock {
  blockId: string
  kind: 'text'
  order: number
  raw: string
  hash: string
  text: string
  listLevel?: number
  quote?: boolean
}
export interface CodeBlock {
  blockId: string
  kind: 'code'
  order: number
  raw: string
  hash: string
  lang: string | null
  code: string
  fence: string
  lineCount: number
}
export interface TableBlock {
  blockId: string
  kind: 'table'
  order: number
  raw: string
  hash: string
  rows: string[][]
  align: (string | null)[]
  hasHeader: boolean
}
export interface ImageBlock {
  blockId: string
  kind: 'image'
  order: number
  raw: string
  hash: string
  assetId: string
  alt?: string
  width: number
  height: number
  mime?: string
  caption?: string
}
export interface ChartBlock {
  blockId: string
  kind: 'chart'
  order: number
  raw: string
  hash: string
  syntax: string
  source: string
  assetId?: string
  width?: number
  height?: number
  caption?: string
}
export interface OtherBlock {
  blockId: string
  kind: 'math' | 'footnote' | 'unknown'
  order: number
  raw: string
  hash: string
}
export type ContentBlock =
  | TextBlock
  | CodeBlock
  | TableBlock
  | ImageBlock
  | ChartBlock
  | OtherBlock

export interface BankUnit {
  unitId: string
  docId: string
  topicId: string
  categoryKey: CategoryKey
  order: number
  group: string | null
  title: string
  stem: string
  answer: string
  analysis: string
  difficulty: Difficulty
  tags: string[]
  sourceHash: string
  sourceRange: { startLine: number; endLine: number }
  blocks: ContentBlock[]
}

export interface Option {
  key: string
  text: string
  origin: OptionOrigin
  sourceRef: string | null
}

export interface GenerationMeta {
  method: 'placeholder' | 'rule-based' | 'llm'
  model: string
  promptVersion?: string
  seed?: number | null
  typeReason: string
  distractorStrategy: string[]
  confidence: 'high' | 'medium' | 'low'
}

export interface QuizItem {
  id: string
  unitId: string
  topicId: string
  categoryKey: CategoryKey
  kind: QuizKind
  stem: string
  options: Option[]
  answerKeys: string[]
  difficulty: Difficulty
  tags: string[]
  generation: GenerationMeta
  analysis?: ContentBlock[]
}

export interface SkippedUnit {
  unitId: string
  reason: string
}

export interface MediaAsset {
  assetId: string
  alt?: string
  width: number
  height: number
  mime?: string
  bytes?: number
  caption?: string
  variants?: Record<string, string>
}

export interface Counts {
  units: number
  quiz: number
  skipped: number
  dropped: number
  media: number
  topics: number
}

export interface BundleManifest {
  schemaVersion: string
  docId: string
  sourceFile: string
  sourceHash: string
  parserVersion: string
  generatedAt: string
  mediaBase: string
  counts: Counts
  categories: Category[]
  topics: Topic[]
  media: MediaAsset[]
  bank: BankUnit[]
  quiz: QuizItem[]
  skipped: SkippedUnit[]
}
