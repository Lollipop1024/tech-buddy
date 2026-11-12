// 管理控制台契约（§4.12.4）：文档清单、鉴权结果与解析报告
import type { QuestionItem } from './domain'

/** 文档状态机：uploaded(已上传) → parsed(已解析) → published(已发布) / archived(已撤销) */
export type DocumentStatus = 'uploaded' | 'parsed' | 'published' | 'archived'

export interface DocumentMeta {
  docId: string
  fileName: string
  displayName: string
  category: string
  fileID: string
  status: DocumentStatus
  questionCount: number
  createdAt: number
}

export interface CheckAdminResult {
  isAdmin: boolean
  needsSetup?: boolean
  openid?: string
}

export interface ParseReport {
  sourceFile: string
  docId: string
  family: string
  questionCount: number
  qaCount: number
  trapCount: number
  knowledgeCount: number
  warnings: string[]
  skipped: boolean
  upsert?: { added: number; updated: number; kept: number; failed: number }
}

/** 题目可更新字段（对应云函数 QUESTION_PATCH_KEYS 白名单） */
export type QuestionPatch = Partial<
  Pick<
    QuestionItem,
    | 'kind'
    | 'options'
    | 'answerKeys'
    | 'answer'
    | 'title'
    | 'content'
    | 'tags'
    | 'difficulty'
    | 'status'
    | 'order'
    | 'section'
  >
>
