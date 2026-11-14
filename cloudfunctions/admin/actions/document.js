'use strict'
// 文档类 action（§4.12.5）：清单、重命名/分类、状态、删除
// 全部由 index.js 统一鉴权后调用；本模块不自行判断身份。
//
// 注：原 uploadDocument（上传 md 到云存储并登记）随「云端解析下线」已移除；
//     文档登记改由 replaceBundle action 负责（admin-tool 导出 bundle 上传时整包登记）。

/**
 * 题库列表：只回传管理台需要的元数据（不含整包 bundle，避免响应体过大/超时）。
 * note 统一兜底为空串，保证前端「有备注才展示」的判断稳定；历史文档缺字段也能正常渲染。
 */
async function listDocuments(event, ctx) {
  const res = await ctx.docs.orderBy('createdAt', 'desc').limit(100).get()
  const data = (res.data || []).map((d) => ({
    docId: d.docId,
    fileName: d.fileName || '',
    displayName: d.displayName || d.fileName || d.docId,
    category: d.category || '',
    note: typeof d.note === 'string' ? d.note : '',
    status: d.status || 'uploaded',
    questionCount: d.questionCount || 0,
    createdAt: d.createdAt || 0
  }))
  return { success: true, data }
}

/**
 * 公开只读：返回「最新已发布」题库的整包 bundle，供小程序端用户页（题库/精读/刷题/首页）展示。
 * - 仅取 status=published 的文档（发布门禁）：上传后为草稿，必须在题库管理「发布」后才对用户生效；
 * - 取 createdAt 倒序第一条；仅回传 bundle 内容本身，不暴露文档元数据（displayName/category/note 等）；
 * - 无已发布数据集时返回 data:null，调用方据此回退到本地样本（开发/离线兜底）。
 */
async function getPublishedBundle(event, ctx) {
  const res = await ctx.docs
    .where({ status: 'published' })
    .orderBy('createdAt', 'desc')
    .limit(1)
    .get()
  if (!res.data || res.data.length === 0) return { success: true, data: null }
  const doc = res.data[0]
  return { success: true, data: doc.bundle ?? null }
}

async function renameDocument(event, ctx) {
  // 纯元数据（显示名 / 分类 / 备注），不触发重新解析
  const data = { displayName: event.displayName, category: event.category }
  if (typeof event.note === 'string') data.note = event.note
  await ctx.docs.where({ docId: event.docId }).update({ data })
  return { success: true }
}

async function setDocumentStatus(event, ctx) {
  // 文档状态与题目状态联动：仅 published 公开；其余（草稿 / 取消发布）一律置 draft，
  // 避免 listPublishedQuestions 在未发布时泄漏题目。
  await ctx.docs.where({ docId: event.docId }).update({ data: { status: event.status } })
  await ctx.questions
    .where({ docId: event.docId })
    .update({ data: { status: event.status === 'published' ? 'published' : 'draft' } })
  return { success: true }
}

async function removeDocument(event, ctx) {
  await ctx.docs.where({ docId: event.docId }).remove()
  await ctx.questions.where({ docId: event.docId }).remove()
  return { success: true }
}

module.exports = {
  listDocuments,
  getPublishedBundle,
  renameDocument,
  setDocumentStatus,
  removeDocument
}
