'use strict'
// 云函数 admin —— 唯一后端入口（§4.12.2 / §4.12.5）
// 本文件只负责：初始化、鉴权、action 路由分发。业务逻辑见 actions/ 与 parse-handler.cjs。
// 安全模型：身份只取 cloud.getWXContext().OPENID（微信会话注入，客户端无法伪造）。
// 数据层：微信云开发 NoSQL 文档库（cloud.database()），目标环境 tech-buddy（微信体验版）。
//         微信会话上下文与云存储同样由 wx-server-sdk 提供（cloud.getWXContext / uploadFile / downloadFile）。
const cloud = require('wx-server-sdk')
const { handleParse } = require('./parse-handler.cjs')
const documentActions = require('./actions/document')
const questionActions = require('./actions/question')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

// 环境变量（云开发控制台配置，不进代码包）
const DEV_BYPASS = process.env.ADMIN_DEV_BYPASS === '1' // 仅开发环境置 1，上线前必须关闭
const ADMIN_OPENID = process.env.ADMIN_OPENID || ''

const currentOpenid = () => cloud.getWXContext().OPENID || ''

function isAdmin() {
  if (DEV_BYPASS) return true
  return !!ADMIN_OPENID && currentOpenid() === ADMIN_OPENID
}

// 非管理员调用写审计日志（不提示、不泄漏接口信息）
async function audit(action) {
  try {
    await db.collection('admin_audit').add({
      data: { action, openid: currentOpenid(), ts: Date.now() }
    })
  } catch (e) {
    console.warn('[admin] audit write failed', e)
  }
}

// 首次绑定辅助：ADMIN_OPENID 尚未配置时，把第一个带有效 openid 的调用者的 openid 写入审计集合，
// 便于在开发者工具「数据库 → admin_audit」中查到后回填 ADMIN_OPENID 并关闭 ADMIN_DEV_BYPASS。
// 一旦 ADMIN_OPENID 已配置即停止写入，避免重复刷集合。
async function recordBootstrapOpenid() {
  if (ADMIN_OPENID) return
  const openid = currentOpenid()
  if (!openid) return
  try {
    await db.collection('admin_audit').add({
      data: { action: 'bootstrap', openid, ts: Date.now() }
    })
  } catch (e) {
    console.warn('[admin] bootstrap record failed', e)
  }
}

// 只读：不返回任何管理员名单，仅返回布尔；未配置时返回调用者自己的 openid 供初始化
function checkAdmin() {
  if (DEV_BYPASS) return { isAdmin: true, openid: currentOpenid() }
  if (ADMIN_OPENID) return { isAdmin: isAdmin(), openid: currentOpenid() }
  console.log('[admin] ADMIN_OPENID not set, current OPENID =', currentOpenid())
  return { isAdmin: false, needsSetup: true, openid: currentOpenid() }
}

const buildContext = () => ({
  cloud,
  db,
  docs: db.collection('documents'),
  questions: db.collection('questions')
})

// 免鉴权白名单：仅只读 / 计算类 action；任何写操作都不在此列
const PUBLIC_ACTIONS = new Set(['checkAdmin', 'listPublishedQuestions', 'askAI'])

const ROUTES = {
  checkAdmin: () => ({ success: true, data: checkAdmin() }),
  listPublishedQuestions: (event, c) => questionActions.listPublishedQuestions(event, c),
  // §5.2 MVP 待接入：保持统一调用形状，返回明确结果而非不存在的 HTTP 端点
  askAI: () => ({ success: false, message: 'AI 功能待接入（§5.2）' }),

  uploadDocument: (event, c) => documentActions.uploadDocument(event, c),
  parse: (event, c) =>
    handleParse({
      docId: event.docId,
      docs: c.docs,
      questions: c.questions,
      downloadFile: (opts) => cloud.downloadFile(opts),
      parser: require('./parser-core.cjs')
    }),
  listDocuments: (event, c) => documentActions.listDocuments(event, c),
  renameDocument: (event, c) => documentActions.renameDocument(event, c),
  setDocumentStatus: (event, c) => documentActions.setDocumentStatus(event, c),
  removeDocument: (event, c) => documentActions.removeDocument(event, c),

  listQuestions: (event, c) => questionActions.listQuestions(event, c),
  updateQuestion: (event, c) => questionActions.updateQuestion(event, c)
}

exports.main = async (event) => {
  const action = event && event.action
  if (!action || !ROUTES[action]) return { success: false }

  // —— 安全边界：非白名单 action 一律强制鉴权 ——
  if (!PUBLIC_ACTIONS.has(action) && !isAdmin()) {
    await audit(action)
    return { success: false } // 静默失败，不提示「非管理员」
  }

  // 开发期首次调用记录 openid，便于回填 ADMIN_OPENID（见 recordBootstrapOpenid；ADMIN_OPENID 配置后自动停止）
  await recordBootstrapOpenid()

  try {
    return await ROUTES[action](event, buildContext())
  } catch (e) {
    console.error('[admin] action failed', action, e)
    return { success: false, message: 'action failed' }
  }
}
