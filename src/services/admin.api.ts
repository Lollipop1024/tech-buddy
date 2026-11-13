import { callCloud } from './cloud'
import type {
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
/** replaceBundle 返回：整包写入的新增 / 移除题数 */
export interface ImportBundleResult {
  success: boolean
  message?: string
  data: { added: number; removed: number }
}

export function importBundle(bundle: unknown) {
  return callCloud<ImportBundleResult>('replaceBundle', { bundle })
}

// —— 文档管理 ——
export function listDocuments() {
  return callCloud<DocumentMeta[]>('listDocuments')
}

export function renameDocument(
  docId: string,
  displayName: string,
  category: string
) {
  return callCloud('renameDocument', { docId, displayName, category })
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
