'use strict'
// 题目类 action（§4.12.5）：前台只读、管理台清单、字段白名单更新

// 前台可见字段白名单：避免内部字段外泄
const PUBLIC_FIELDS = [
  'id', 'docId', 'sourceFile', 'jobRole', 'part', 'partOrder', 'section',
  'type', 'kind', 'title', 'content', 'answer', 'options', 'answerKeys',
  'tags', 'difficulty', 'status', 'order'
]

// 题目可更新字段白名单：防止客户端夹带 _openid / docId 等越权字段
const QUESTION_PATCH_KEYS = [
  'kind', 'options', 'answerKeys', 'answer', 'title', 'content',
  'tags', 'difficulty', 'status', 'order', 'section'
]

function pickPatch(patch = {}) {
  const data = {}
  for (const key of QUESTION_PATCH_KEYS) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) data[key] = patch[key]
  }
  return data
}

function pickPublic(record) {
  const out = {}
  for (const key of PUBLIC_FIELDS) {
    if (record[key] !== undefined) out[key] = record[key]
  }
  return out
}

/** 免鉴权只读：只返回 published，且不返回 draft/archived（§4.12.2） */
async function listPublishedQuestions(event, ctx) {
  const where = { status: 'published' }
  if (event.jobRole) where.jobRole = event.jobRole
  const res = await ctx.questions.where(where).orderBy('order', 'asc').limit(100).get()
  return { success: true, data: res.data.map(pickPublic) }
}

async function listQuestions(event, ctx) {
  const res = await ctx.questions
    .where({ docId: event.docId })
    .orderBy('order', 'asc')
    .limit(200)
    .get()
  return { success: true, data: res.data }
}

async function updateQuestion(event, ctx) {
  await ctx.questions.doc(event.id).update({ data: pickPatch(event.patch) })
  return { success: true }
}

module.exports = {
  listPublishedQuestions,
  listQuestions,
  updateQuestion,
  PUBLIC_FIELDS,
  QUESTION_PATCH_KEYS,
  pickPatch,
  pickPublic
}
