'use strict'
// 文档类 action（§4.12.5）：清单、重命名/分类、状态、删除
// 全部由 index.js 统一鉴权后调用；本模块不自行判断身份。
//
// 注：原 uploadDocument（上传 md 到云存储并登记）随「云端解析下线」已移除；
//     文档登记改由 replaceBundle action 负责（admin-tool 导出 bundle 上传时整包登记）。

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
  listDocuments,
  renameDocument,
  setDocumentStatus,
  removeDocument
}
