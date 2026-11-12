import Taro from '@tarojs/taro'
import { callCloud } from './cloud'
import type {
  CheckAdminResult,
  DocumentMeta,
  DocumentStatus,
  ParseReport,
  QuestionItem,
  QuestionPatch
} from '@/types'

// —— 会话层：只取云端布尔，不持久化、不进全局 store ——
export function checkAdmin() {
  return callCloud<CheckAdminResult>('checkAdmin')
}

// —— 文档上传（§4.12.3）：文件内容经云函数鉴权后写云存储并原子登记，
//     客户端不再直连云存储，也不再自行提交 fileID ——
export function uploadDocument(tempFilePath: string, docId: string) {
  const contentBase64 = Taro.getFileSystemManager().readFileSync(
    tempFilePath,
    'base64'
  ) as string
  return callCloud<{ docId: string; fileID: string; bytes: number }>('uploadDocument', {
    docId,
    fileName: `${docId}.md`,
    contentBase64
  })
}

export function parseDocument(docId: string) {
  return callCloud<ParseReport>('parse', { docId })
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
