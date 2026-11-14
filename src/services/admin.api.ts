import { callCloud } from './cloud'
import type {
  Bundle,
  CheckAdminResult,
  DocumentMeta,
  DocumentStatus,
  QuestionItem,
  QuestionPatch
} from '@/types'

// —— 会话层：只取云端布尔，不持久化、不进全局 store ——
export function checkAdmin() {
  return callCloud<CheckAdminResult>('checkAdmin')
}

// —— 导入 bundle（解析收敛）：admin-tool 导出 BundleManifest JSON，小程序选文件后整包上传 ——
/**
 * replaceBundle 的返回体。
 * 注意：callCloud 已把云函数的 `result.data` 解包返回，因此这里是「data 本身」而非外层包裹；
 * 失败会以 CloudError 抛出（message 为云函数给出的原因），不会以 success:false 返回。
 */
export interface ImportBundleResult {
  docId: string
  sourceHash: string
  removed: number
  added: number
  failed: number
}

export function importBundle(bundle: unknown) {
  return callCloud<ImportBundleResult>('replaceBundle', { bundle })
}

// —— 文档管理 ——
export function listDocuments() {
  return callCloud<DocumentMeta[]>('listDocuments')
}

// —— 读取已发布数据集（公开）：小程序用户页拉取最新上传的整包 bundle ——
// 返回 null 表示云端尚无数据集，调用方回退到本地样本（旧方案兼容）。
export function fetchPublishedBundle() {
  return callCloud<Bundle | null>('getPublishedBundle')
}

export function renameDocument(
  docId: string,
  displayName: string,
  category: string,
  note?: string
) {
  return callCloud('renameDocument', { docId, displayName, category, note })
}

export function setDocumentStatus(docId: string, status: DocumentStatus) {
  return callCloud('setDocumentStatus', { docId, status })
}

export function removeDocument(docId: string) {
  return callCloud('removeDocument', { docId })
}

// —— 题目管理 ——
export function listQuestions(docId: string) {
  return callCloud<QuestionItem[]>('listQuestions', { docId })
}

export function updateQuestion(id: string, patch: QuestionPatch) {
  return callCloud('updateQuestion', { id, patch })
}
