'use strict'
// 文档类 action（§4.12.5）：上传、清单、重命名/分类、状态、删除
// 全部由 index.js 统一鉴权后调用；本模块不自行判断身份。

const DOC_ID_RE = /^[A-Za-z0-9_-]{1,64}$/
// 云函数入参体积限制：base64 后约 1.33MB，故原文限 1MB（§4.10.1 单份建议 ≤1MB）
const MAX_UPLOAD_BYTES = 1024 * 1024
const RAW_PREFIX = 'questions-raw/'

async function uploadDocument(event, ctx) {
  const { docId, fileName, contentBase64 } = event
  if (typeof docId !== 'string' || !DOC_ID_RE.test(docId)) {
    return { success: false, message: 'invalid docId' }
  }
  if (typeof contentBase64 !== 'string' || !contentBase64) {
    return { success: false, message: 'empty file' }
  }
  const buffer = Buffer.from(contentBase64, 'base64')
  if (buffer.length > MAX_UPLOAD_BYTES) {
    return { success: false, message: 'file too large (max 1MB)' }
  }

  // 由云端写入云存储：客户端不再直传，路径不可伪造（§4.12.2 唯一写入口）
  const cloudPath = `${RAW_PREFIX}${docId}.md`
  const uploaded = await ctx.cloud.uploadFile({ cloudPath, fileContent: buffer })
  const fileID = uploaded.fileID

  // 上传与登记原子化，fileID 不由客户端提供
  const docs = ctx.docs
  const exist = await docs.where({ docId }).limit(1).get()
  const now = Date.now()
  if (exist.data.length) {
    await docs.doc(exist.data[0]._id).update({
      data: { fileName, fileID, status: 'uploaded', updatedAt: now }
    })
  } else {
    await docs.add({
      data: {
        docId,
        fileName,
        displayName: fileName,
        category: '',
        fileID,
        status: 'uploaded',
        questionCount: 0,
        createdAt: now
      }
    })
  }
  return { success: true, data: { docId, fileID, bytes: buffer.length } }
}

async function listDocuments(event, ctx) {
  const res = await ctx.docs.orderBy('createdAt', 'desc').limit(100).get()
  return { success: true, data: res.data }
}

async function renameDocument(event, ctx) {
  // 纯元数据，不触发重解析
  await ctx.docs.where({ docId: event.docId }).update({
    data: { displayName: event.displayName, category: event.category }
  })
  return { success: true }
}

async function setDocumentStatus(event, ctx) {
  await ctx.docs.where({ docId: event.docId }).update({ data: { status: event.status } })
  if (event.status === 'published' || event.status === 'archived') {
    await ctx.questions
      .where({ docId: event.docId })
      .update({ data: { status: event.status } })
  }
  return { success: true }
}

async function removeDocument(event, ctx) {
  await ctx.docs.where({ docId: event.docId }).remove()
  await ctx.questions.where({ docId: event.docId }).remove()
  return { success: true }
}

module.exports = {
  uploadDocument,
  listDocuments,
  renameDocument,
  setDocumentStatus,
  removeDocument,
  DOC_ID_RE,
  MAX_UPLOAD_BYTES,
  RAW_PREFIX
}
