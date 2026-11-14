// 管理控制台契约（§4.12.4）：文档清单、鉴权结果与解析报告
import type { QuestionItem } from './domain'

/**
 * 题库（文档）状态机：
 * - uploaded：已上传草稿（默认）——仅可在题库管理中查看，**发布后**才被题库查询使用；
 * - published：已发布——小程序用户页可读取该 bundle；
 * - parsed / archived：历史兼容值（旧数据），一律按「未发布」处理。
 */
export type DocumentStatus = 'uploaded' | 'parsed' | 'published' | 'archived'

export interface DocumentMeta {
  docId: string
  fileName: string
  displayName: string
  category: string
  /** 管理员备注（纯元数据说明，不参与检索/解析） */
  note?: string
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
