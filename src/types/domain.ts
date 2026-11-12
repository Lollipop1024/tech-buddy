// 领域模型：题目与题型（§4.5 / §4.12.4）
// 契约：以下必填字段与 scripts/parser-core.cjs 的 QUESTION_SCHEMA.required 一一对应，
// 由 tests/schema-contract.test.mjs 做构建期断言。

export type QuestionType = 'qa' | 'trap' | 'knowledge' | 'index'
export type Difficulty = 'easy' | 'medium' | 'hard'

/** 题型（§4.12.4）：问答/单选/多选/判断，缺省 essay */
export type QuestionKind = 'essay' | 'single' | 'multiple' | 'judge'

/** 题目状态机（§4.12.3）：draft(已解析待配置) → published(前台可见) → archived(已撤销) */
export type QuestionStatus = 'draft' | 'published' | 'archived'

export interface QuestionOption {
  key: string
  text: string
}

export interface QuestionItem {
  id: string
  docId: string
  sourceFile: string
  jobRole: string
  part: string
  partOrder: number
  section?: string
  type: QuestionType
  kind: QuestionKind
  title: string
  content: string
  answer?: string
  options?: QuestionOption[]
  answerKeys?: string[]
  tags: string[]
  difficulty?: Difficulty
  status: QuestionStatus
  order: number
}
