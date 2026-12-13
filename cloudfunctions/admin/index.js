'use strict'
/**
 * 云函数 admin —— 唯一后端入口。
 * 只负责初始化、鉴权与 action 路由；目录逻辑见 actions/catalog.js。
 * 身份仅取 cloud.getWXContext().OPENID（客户端无法伪造）。
 */
const cloud = require('wx-server-sdk')
const catalogActions = require('./actions/catalog')
const feedbackActions = require('./actions/feedback')
const userStateActions = require('./actions/user-state')
const authActions = require('./actions/auth')
const notifyActions = require('./actions/notify')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

// 开发期置 1 跳过鉴权；生产必须关闭并配置 ADMIN_OPENID（二选一，不可同时生效）
const DEV_BYPASS = process.env.ADMIN_DEV_BYPASS === '1'
const ADMIN_OPENID = process.env.ADMIN_OPENID || ''

const currentOpenid = () => cloud.getWXContext().OPENID || ''

function isAdmin() {
  if (DEV_BYPASS) return true
  return Boolean(ADMIN_OPENID) && currentOpenid() === ADMIN_OPENID
}

/** 非管理员写操作写审计，不向客户端暴露权限细节 */
async function audit(action) {
  try {
    await db.collection('admin_audit').add({
      data: { action, openid: currentOpenid(), ts: Date.now() }
    })
  } catch (error) {
    console.warn('[admin] audit write failed', error)
  }
}

/** 首次绑定辅助：未配置 ADMIN_OPENID 时记录调用者 openid 供回填 */
async function recordBootstrapOpenid() {
  if (ADMIN_OPENID) return
  const openid = currentOpenid()
  if (!openid) return
  try {
    await db.collection('admin_audit').add({ data: { action: 'bootstrap', openid, ts: Date.now() } })
  } catch (error) {
    console.warn('[admin] bootstrap record failed', error)
  }
}

/** 只读：仅返回布尔与初始化提示，不返回管理员名单 */
function checkAdmin() {
  if (DEV_BYPASS) return { isAdmin: true, openid: currentOpenid() }
  if (ADMIN_OPENID) return { isAdmin: isAdmin(), openid: currentOpenid() }
  console.log('[admin] ADMIN_OPENID not set, current OPENID =', currentOpenid())
  return { isAdmin: false, needsSetup: true, openid: currentOpenid() }
}

const buildContext = () => ({ cloud, db, actions: { ensureCollections: catalogActions.ensureCollections } })

// 免鉴权白名单：目录只读 + 反馈公开提交/自查 + 用户登录 + 用户态同步（按服务端 openid 隔离）；
// 反馈的读取与处理、目录写入仍限管理员
const PUBLIC_ACTIONS = new Set([
  'checkAdmin', 'getCatalog', 'getEntries', 'getEntry',
  'submitFeedback', 'getMyFeedback',
  'getUserState', 'saveUserState',
  'login', 'sendPhoneCode', 'loginByPhone'
])

// 高频只读、登录与用户态写入不应触发管理员 openid 探测审计，避免审计表被流量污染；
// 管理员身份探测仍由 checkAdmin 承担，首次配置流程不受影响。
// getCatalog / getEntry 是每次打开详情页必经的公开 action，写入审计只有成本没有收益。
const BOOTSTRAP_SKIP_ACTIONS = new Set([
  'getCatalog', 'getEntries', 'getEntry',
  'submitFeedback', 'getMyFeedback', 'getUserState', 'saveUserState',
  'login', 'sendPhoneCode', 'loginByPhone'
])

const ROUTES = {
  checkAdmin: () => ({ success: true, data: checkAdmin() }),
  getCatalog: (event, context) => catalogActions.getCatalog(event, context),
  getEntries: (event, context) => catalogActions.getEntries(event, context),
  getEntry: (event, context) => catalogActions.getEntry(event, context),
  replaceCatalog: (event, context) => catalogActions.replaceCatalog(event, context),
  replaceDirection: (event, context) => catalogActions.replaceDirection(event, context),
  clearCatalog: (event, context) => catalogActions.clearCatalog(event, context),
  submitFeedback: (event, context) => feedbackActions.submitFeedback(event, context),
  getMyFeedback: (event, context) => feedbackActions.getMyFeedback(event, context),
  getFeedback: (event, context) => feedbackActions.getFeedback(event, context),
  updateFeedbackStatus: (event, context) => feedbackActions.updateFeedbackStatus(event, context),
  getUserState: (event, context) => userStateActions.getUserState(event, context),
  saveUserState: (event, context) => userStateActions.saveUserState(event, context),
  login: (event, context) => authActions.login(event, context),
  sendPhoneCode: (event, context) => authActions.sendPhoneCode(event, context),
  loginByPhone: (event, context) => authActions.loginByPhone(event, context)
}

// 破坏性 action 清单：成功执行后额外写审计，保证可追溯
const DESTRUCTIVE_ACTIONS = new Set(['clearCatalog'])

exports.main = async (event) => {
  // 定时触发器：flush 待发队列并汇总发送邮件。
  // 定时器事件没有 action 也没有用户身份，必须在鉴权与 action 路由之前处理。
  if (event && event.Type === 'Timer') {
    try {
      return { success: true, data: await notifyActions.flush(buildContext()) }
    } catch (error) {
      console.error('[admin] timer flush failed', error)
      return { success: false, message: error instanceof Error ? error.message : 'timer failed' }
    }
  }

  const action = event && event.action
  if (!action || !ROUTES[action]) return { success: false }

  if (!PUBLIC_ACTIONS.has(action) && !isAdmin()) {
    await audit(action)
    return { success: false }
  }

  if (!BOOTSTRAP_SKIP_ACTIONS.has(action)) await recordBootstrapOpenid()

  try {
    const result = await ROUTES[action](event, buildContext())
    // 破坏性操作无论成败都留痕（reject 场景走 catch 分支的 audit）
    if (DESTRUCTIVE_ACTIONS.has(action) && result && result.success) {
      await audit(action)
    }
    return result
  } catch (error) {
    console.error('[admin] action failed', action, error)
    if (DESTRUCTIVE_ACTIONS.has(action)) await audit(action)
    return { success: false, message: error instanceof Error ? error.message : 'action failed' }
  }
}
