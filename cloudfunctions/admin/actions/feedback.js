'use strict'
/**
 * 用户反馈 action：公开提交 + 用户自查 + 管理员处理。
 *
 * 存储模型（docs/data-model.md §7）：`feedback` 集合逐条保存用户反馈，
 * 每条包含分类、描述、联系方式、状态与处理记录（note）。
 *
 * 隐私与权限：
 * - 提交与自查是公开 action，但只读写「当前调用者 openid」自己的记录（getMyFeedback）；
 * - 联系方式仅管理员 action（getFeedback / updateFeedbackStatus）可读，普通用户只能看到自己提交的记录；
 * - 状态标记与处理记录只允许管理员写入，云函数侧二次鉴权，前端 AdminGate 仅做体验层拦截。
 */
const notifyActions = require('./notify')
const webhookActions = require('./webhook')

const COLLECTION = 'feedback'
const MAX_DESCRIPTION = 500
const MAX_CONTACT = 60
const MAX_NOTE = 200
const MIN_DESCRIPTION = 10
const CATEGORY_IDS = ['content', 'feature', 'ui', 'other']
const STATUS_IDS = ['pending', 'processing', 'resolved']
// 题目反馈的关联字段与截图约束，与端上 services/feedback.ts 同口径
const MAX_IMAGES = 3
const MAX_ENTRY_ID = 128
const MAX_ENTRY_TITLE = 200
const MAX_FILE_ID = 500
const FILE_ID_PREFIX = 'cloud://'

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNonEmpty = (v) => typeof v === 'string' && v.trim().length > 0
const isWithin = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max

/**
 * 归一化可选的题目关联字段：非法值直接抛错，避免脏数据进入反馈集合。
 * @param {unknown} raw - 客户端传入的 entryId / entryTitle
 * @param {number} max - 该字段允许的最大长度
 * @param {string} label - 错误提示中的字段名
 * @returns {string|undefined} 归一化后的值，未传时为 undefined
 */
function normalizeOptionalText(raw, max, label) {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (typeof raw !== 'string' || raw.length > max) throw new Error(`${label}非法或过长`)
  return raw.trim()
}

/**
 * 归一化截图 fileID 列表：只接受云存储 fileID，最多 MAX_IMAGES 张。
 * @param {unknown} raw - 客户端传入的 images 数组
 * @returns {string[]} 合法 fileID 列表，未传时为空数组
 */
function normalizeImages(raw) {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw) || raw.length > MAX_IMAGES) throw new Error(`截图最多 ${MAX_IMAGES} 张`)
  return raw.map((fileId) => {
    if (typeof fileId !== 'string' || !fileId.startsWith(FILE_ID_PREFIX) || fileId.length > MAX_FILE_ID) {
      throw new Error('截图地址非法')
    }
    return fileId
  })
}

/** 归一化反馈分类，非法值抛错（由 index.js 统一转 success:false） */
function normalizeCategory(raw) {
  if (!CATEGORY_IDS.includes(raw)) throw new Error('反馈分类非法')
  return raw
}

/** 归一化处理状态，非法值抛错 */
function normalizeStatus(raw) {
  if (!STATUS_IDS.includes(raw)) throw new Error('反馈状态非法')
  return raw
}

/**
 * 公开提交：校验并写入反馈记录，状态默认待处理。
 * @param {object} event - 事件体，需带 category / description / contact
 * @returns {Promise<{success:boolean,data:object}>} 提交后的记录（含云端 _id）
 */
async function submitFeedback(event, context) {
  const openid = context.cloud.getWXContext().OPENID || ''
  const category = normalizeCategory(event.category)
  const description = event.description
  if (!isWithin(description, MIN_DESCRIPTION, MAX_DESCRIPTION)) {
    throw new Error(`问题描述需在 ${MIN_DESCRIPTION}-${MAX_DESCRIPTION} 字之间`)
  }
  const contact = typeof event.contact === 'string' ? event.contact.trim().slice(0, MAX_CONTACT) : ''
  // 题目反馈：详情页提交时携带题目 ID 与标题快照；普通反馈不带这两个字段
  const entryId = normalizeOptionalText(event.entryId, MAX_ENTRY_ID, '题目 ID')
  const entryTitle = normalizeOptionalText(event.entryTitle, MAX_ENTRY_TITLE, '题目标题')
  const images = normalizeImages(event.images)

  // 集合不存在（首次部署未建表）时自动补建，避免 -502005 报错。
  await context.actions.ensureCollections(context.db, [COLLECTION])
  const payload = {
    openid,
    category,
    description: description.trim(),
    contact,
    status: 'pending',
    note: '',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    entryId,
    entryTitle,
    images
  }
  const res = await context.db.collection(COLLECTION).add({ data: payload })
  const result = { success: true, data: { id: res._id, ...payload } }

  // 结构化日志：开发者在云开发控制台检索 [FEEDBACK][NEW] 即可定位每一次新提交。
  // 只记录 openid 后四位与元数据，联系方式和反馈正文不进日志，避免敏感信息扩散。
  console.info('[FEEDBACK][NEW]', JSON.stringify({
    id: result.data.id,
    category: payload.category,
    entryId: payload.entryId || '',
    openidTail: openid.slice(-4),
    createdAt: payload.createdAt
  }))

  // 邮件推送在落库之后执行：入队/发送失败只记录日志，不改变提交成功的结果
  try {
    await notifyActions.enqueue(context, result.data)
  } catch (error) {
    console.warn('[feedback] 邮件推送入队失败（不影响提交）', error && error.message)
  }
  // 群机器人通知独立于邮件：即使邮件未配置，Webhook 也能让开发者即时感知。
  try {
    await webhookActions.notifyWebhook(result.data)
  } catch (error) {
    console.warn('[feedback] 群机器人通知失败（不影响提交）', error && error.message)
  }
  return result
}

/**
 * 公开自查：返回当前用户提交的全部反馈（按时间倒序）。
 * 未登录（无 openid）时返回空列表，避免把他人的反馈泄漏给未绑定用户。
 * @returns {Promise<{success:boolean,data:object}>} 本人反馈列表
 */
async function getMyFeedback(event, context) {
  const openid = context.cloud.getWXContext().OPENID || ''
  if (!openid) return { success: true, data: { items: [], total: 0 } }
  const res = await context.db
    .collection(COLLECTION)
    .where({ openid })
    .orderBy('createdAt', 'desc')
    .limit(100)
    .get()
  const items = (res.data || []).map(toClientItem)
  return { success: true, data: { items, total: items.length } }
}

/**
 * 管理员查看：支持按状态 / 分类过滤，返回全部反馈（含联系方式）。
 * @param {object} event - 事件体，可带 status / category / limit / offset
 * @returns {Promise<{success:boolean,data:object}>} 反馈列表与总数
 */
async function getFeedback(event, context) {
  const query = context.db.collection(COLLECTION).orderBy('createdAt', 'desc')
  const where = {}
  if (event.status && STATUS_IDS.includes(event.status)) where.status = event.status
  if (event.category && CATEGORY_IDS.includes(event.category)) where.category = event.category
  const filtered = Object.keys(where).length ? query.where(where) : query

  const limit = Math.min(100, Math.max(1, Number(event.limit) || 50))
  const offset = Math.max(0, Number(event.offset) || 0)
  const countRes = await filtered.count()
  const res = await filtered.skip(offset).limit(limit).get()
  const items = (res.data || []).map(toClientItem)
  return { success: true, data: { items, total: countRes.total } }
}

/**
 * 管理员处理：标记状态并追加处理记录。
 * 状态与处理记录是开发者响应反馈的唯一入口，写入即留痕（updatedAt 更新）。
 * @param {object} event - 事件体，需带 id / status / note
 * @returns {Promise<{success:boolean,data:object}>} 更新后的记录
 */
async function updateFeedbackStatus(event, context) {
  const id = String(event.id || '')
  if (!id) throw new Error('反馈 ID 缺失')
  const status = normalizeStatus(event.status)
  const note = typeof event.note === 'string' ? event.note.trim().slice(0, MAX_NOTE) : ''

  await context.actions.ensureCollections(context.db, [COLLECTION])
  await context.db.collection(COLLECTION).doc(id).update({
    data: { status, note, updatedAt: Date.now() }
  })
  return { success: true, data: { id, status, note } }
}

/** 转成客户端可见字段：剥离 openid，保留联系方式（仅管理员端使用） */
function toClientItem(doc) {
  return {
    id: doc._id,
    category: doc.category,
    description: doc.description,
    contact: doc.contact || '',
    status: doc.status,
    note: doc.note || '',
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    entryId: doc.entryId || '',
    entryTitle: doc.entryTitle || '',
    images: Array.isArray(doc.images) ? doc.images : []
  }
}

module.exports = {
  submitFeedback,
  getMyFeedback,
  getFeedback,
  updateFeedbackStatus,
  CATEGORY_IDS,
  STATUS_IDS,
  COLLECTION,
  MAX_IMAGES
}
