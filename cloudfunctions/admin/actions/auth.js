'use strict'
/**
 * 用户登录 action（docs/data-model.md §5.3）。
 *
 * 触发方式：admin 云函数按 action 分发，三个 action 均为公开白名单，无需管理员权限。
 * 身份始终取 cloud.getWXContext().OPENID；客户端传入的 openid / ownerKey 一律忽略。
 *
 * 入参与出参：
 * - login({ code, nickname?, nicknameConsent? }) → AuthUser（微信授权登录；nickname 来自端上
 *   type="nickname" 输入框，nicknameConsent=false 表示该用户跳过昵称授权，仅本机使用、不同步）
 * - sendPhoneCode({ phone })   → { expiresIn, resendIn, devCode? }
 * - loginByPhone({ phone, code }) → AuthUser（手机号验证码登录）
 *
 * 依赖集合：users（按 openid 一条）、phone_codes（按手机号一条，验证码哈希）、
 * phone_bindings（按手机号一条，绑定 openid，保证一号一账户）。
 */
const crypto = require('crypto')
const http = require('http')
const https = require('https')

const USERS = 'users'
const PHONE_CODES = 'phone_codes'
const PHONE_BINDINGS = 'phone_bindings'
const CODE_LENGTH = 6
const CODE_TTL_MS = 5 * 60 * 1000
const RESEND_INTERVAL_MS = 60 * 1000
const DAILY_WINDOW_MS = 24 * 60 * 60 * 1000
const MAX_DAILY_SENDS = 5
const MAX_VERIFY_ATTEMPTS = 5
const NICKNAME_MAX_CHARS = 20
const PHONE_RE = /^1[3-9]\d{9}$/
const CODE_RE = /^\d{6}$/

/**
 * 昵称归一化：去掉首尾空白并按 Unicode 码点截断，避免拆散 emoji 代理对。
 * 昵称只用于展示，不参与任何鉴权或身份判断；非法输入一律降级为空串。
 * @param {unknown} value - 端上传入的微信昵称
 * @returns {string} 最长 20 个码点的安全昵称
 */
function sanitizeNickname(value) {
  if (typeof value !== 'string') return ''
  return Array.from(value.trim()).slice(0, NICKNAME_MAX_CHARS).join('')
}

/** 手机号脱敏：仅保留前三位与后四位，避免把完整号码下发到客户端 */
function maskPhone(phone) {
  return typeof phone === 'string' && phone.length === 11 ? `${phone.slice(0, 3)}****${phone.slice(7)}` : ''
}

/** 校验大陆手机号；非法输入直接给出可读错误，不落库 */
function validatePhone(phone) {
  if (typeof phone !== 'string' || !PHONE_RE.test(phone)) throw new Error('手机号格式不正确')
  return phone
}

/** 验证码哈希：手机号参与加盐，避免同验证码在不同号码间可复用 */
function hashCode(phone, code) {
  return crypto.createHash('sha256').update(`${phone}:${code}`).digest('hex')
}

/** 用密码学随机源生成 6 位数字，避免 Math.random 的可预测性 */
function randomCode() {
  return String(crypto.randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, '0')
}

/** 首次写入集合：由 index.js 注入的 ensureCollections 统一处理已存在的情况 */
async function ensureCollections(context) {
  await context.actions.ensureCollections(context.db, [USERS, PHONE_CODES, PHONE_BINDINGS])
}

/** 把内部账户记录投影为客户端可见字段（手机号脱敏，不暴露完整号码） */
function publicUser(user) {
  return {
    openid: user.openid,
    phone: user.phone ? maskPhone(user.phone) : null,
    phoneBound: Boolean(user.phone),
    loginMethods: user.loginMethods,
    nickname: user.nickname || '',
    avatar: user.avatar || '',
    nicknameConsent: user.nicknameConsent !== false,
    lastLoginAt: user.lastLoginAt
  }
}

/**
 * 按服务端 openid  upsert 账户；重复登录幂等，createdAt 不回退。
 * @param {object} context - 云函数上下文（cloud / db / actions）
 * @param {string} openid - 服务端身份
 * @param {'wechat'|'phone'} method - 本次登录方式，追加到 loginMethods 去重
 * @param {object} extra - 可选绑定字段：phone（手机号登录）、nickname（微信昵称）、
 *   nicknameConsent（是否同意昵称授权并放行同步；不传时按已同意处理，兼容旧客户端）
 */
async function upsertUser(context, openid, method, extra = {}) {
  await ensureCollections(context)
  const collection = context.db.collection(USERS)
  const now = Date.now()
  const current = await collection.doc(openid).get().catch(() => ({ data: null }))
  const base = current.data || {}
  const methods = Array.isArray(base.loginMethods)
    ? base.loginMethods.filter((item) => item === 'wechat' || item === 'phone')
    : []
  if (!methods.includes(method)) methods.push(method)
  // 不把 _id 放进 data：doc(openid) 已指定主键，重复携带在部分基础库版本会触发写入冲突。
  const user = {
    openid,
    phone: typeof extra.phone === 'string' ? extra.phone : (base.phone || ''),
    loginMethods: methods,
    // 本次带了昵称就覆盖；没带则保留库里已有的，避免手机号登录把昵称抹掉
    nickname: sanitizeNickname(extra.nickname) || (typeof base.nickname === 'string' ? base.nickname : ''),
    avatar: typeof base.avatar === 'string' ? base.avatar : '',
    // 同步资格：本次显式传入则以本次为准（跳过授权为 false），否则保留库里已有值，首次默认 true。
    // 手机号登录路径固定传 true：手机号本身已是强身份标识，不要求昵称授权。
    nicknameConsent:
      typeof extra.nicknameConsent === 'boolean'
        ? extra.nicknameConsent
        : typeof base.nicknameConsent === 'boolean'
          ? base.nicknameConsent
          : true,
    createdAt: typeof base.createdAt === 'number' ? base.createdAt : now,
    updatedAt: now,
    lastLoginAt: now
  }
  // doc().set 自带 upsert 语义：_id 不存在则新建、存在则整体覆盖。
  // 绝不回退到 add({ data: { _id } })：文档已存在时会抛 -502001 DuplicateWrite，
  // 这曾让首次登录在 set 超时后必失败。
  await collection.doc(openid).set({ data: user })
  return publicUser(user)
}

/** 极简 JSON POST：短信网关下发，不引入第三方 SDK 依赖 */
function postJson(url, payload) {
  return new Promise((resolve, reject) => {
    let target
    try {
      target = new URL(url)
    } catch {
      reject(new Error('短信网关地址非法'))
      return
    }
    if (target.protocol !== 'https:' && target.protocol !== 'http:') {
      reject(new Error('短信网关地址非法'))
      return
    }
    const client = target.protocol === 'https:' ? https : http
    const body = JSON.stringify(payload)
    const req = client.request(
      target,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
        timeout: 5000
      },
      (res) => {
        const status = res.statusCode || 0
        res.resume()
        if (status >= 200 && status < 300) resolve()
        else reject(new Error(`短信网关返回 ${status}`))
      }
    )
    req.on('timeout', () => req.destroy(new Error('短信网关超时')))
    req.on('error', reject)
    req.end(body)
  })
}

/**
 * 验证码下发通道：网关优先；开发态打印并返回 devCode；生产无网关直接报错。
 * @returns {Promise<{dev: boolean}>} 是否开发态（决定是否把验证码回传客户端）
 */
async function deliverSms(phone, code) {
  const webhook = process.env.SMS_WEBHOOK_URL || ''
  if (webhook) {
    try {
      await postJson(webhook, { phone, code, scene: 'tech-buddy-login' })
    } catch (error) {
      console.error('[auth] sms delivery failed', error.message)
      throw new Error('验证码发送失败，请稍后重试')
    }
    return { dev: false }
  }
  const isDev =
    process.env.NODE_ENV !== 'production' ||
    process.env.ADMIN_DEV_BYPASS === '1' ||
    process.env.SMS_DEV_MODE === '1'
  if (isDev) {
    // 只打印脱敏号码与验证码，开发期联调用；生产态走不到这里
    console.log('[auth] dev login code for', maskPhone(phone), '=', code)
    return { dev: true }
  }
  throw new Error('短信服务未配置，请联系管理员')
}

/**
 * 微信授权登录：code 来自 Taro.login()，仅确认授权时序；身份只认云上下文。
 * 昵称来自端上 input type="nickname" 经微信官方确认后填入，只作展示资料、不参与鉴权；
 * nicknameConsent=false 表示用户主动跳过昵称授权，账户仅本机使用、云端同步拒绝。
 */
async function login(event, context) {
  const openid = context.cloud.getWXContext().OPENID || ''
  if (!openid) throw new Error('微信授权失败，请在微信客户端内使用')
  if (typeof event.code !== 'string' || !event.code) throw new Error('微信授权失败，请重试')
  return {
    success: true,
    data: await upsertUser(context, openid, 'wechat', {
      nickname: sanitizeNickname(event.nickname),
      nicknameConsent: event.nicknameConsent === false ? false : true
    })
  }
}

/**
 * 下发手机号验证码：60 秒重发间隔、滚动 24 小时最多 5 次、5 分钟有效。
 * 验证码只以哈希落库；开发态出参附带 devCode 供本机联调。
 */
async function sendPhoneCode(event, context) {
  const phone = validatePhone(event.phone)
  const now = Date.now()
  await ensureCollections(context)
  const collection = context.db.collection(PHONE_CODES)
  const previous = await collection.doc(phone).get().catch(() => ({ data: null }))
  let windowStart = now
  let dailyCount = 1
  if (previous.data) {
    if (now - (previous.data.sentAt || 0) < RESEND_INTERVAL_MS) {
      throw new Error('发送过于频繁，请 1 分钟后再试')
    }
    const sameWindow =
      typeof previous.data.windowStart === 'number' && now - previous.data.windowStart < DAILY_WINDOW_MS
    windowStart = sameWindow ? previous.data.windowStart : now
    dailyCount = sameWindow ? (previous.data.dailyCount || 0) + 1 : 1
    if (dailyCount > MAX_DAILY_SENDS) throw new Error('今日验证码次数已用完，请明天再试')
  }

  const code = randomCode()
  const record = {
    phone,
    codeHash: hashCode(phone, code),
    sentAt: now,
    expiresAt: now + CODE_TTL_MS,
    attempts: 0,
    windowStart,
    dailyCount,
    updatedAt: now
  }
  // 与 upsertUser 同理：set 即 upsert，add 回退在记录已存在时会抛 -502001。
  await collection.doc(phone).set({ data: record })
  const delivery = await deliverSms(phone, code)
  return {
    success: true,
    data: {
      expiresIn: CODE_TTL_MS / 1000,
      resendIn: RESEND_INTERVAL_MS / 1000,
      devCode: delivery.dev ? code : ''
    }
  }
}

/**
 * 验证码登录：校验通过后把手机号绑定当前 openid，并登记账户。
 * 一号一账户：已绑其它 openid 时拒绝，防止跨账户串数据；成功后验证码立即失效。
 */
async function loginByPhone(event, context) {
  const phone = validatePhone(event.phone)
  const code = event.code
  if (typeof code !== 'string' || !CODE_RE.test(code)) throw new Error(`请输入 ${CODE_LENGTH} 位验证码`)
  const openid = context.cloud.getWXContext().OPENID || ''
  if (!openid) throw new Error('请在微信客户端内登录')

  await ensureCollections(context)
  const codes = context.db.collection(PHONE_CODES)
  const record = await codes.doc(phone).get().catch(() => ({ data: null }))
  const data = record.data
  if (!data) throw new Error('验证码不存在，请重新获取')
  const now = Date.now()
  if (now > (data.expiresAt || 0)) throw new Error('验证码已过期，请重新获取')
  if ((data.attempts || 0) >= MAX_VERIFY_ATTEMPTS) throw new Error('错误次数过多，请重新获取验证码')
  if (data.codeHash !== hashCode(phone, code)) {
    // 错误尝试累加：暴力枚举在第 5 次后被锁定，必须重新获取验证码
    await codes.doc(phone).update({ data: { attempts: (data.attempts || 0) + 1 } }).catch(() => {})
    throw new Error('验证码错误，请重试')
  }

  const bindings = context.db.collection(PHONE_BINDINGS)
  const binding = await bindings.doc(phone).get().catch(() => ({ data: null }))
  if (binding.data && binding.data.openid !== openid) throw new Error('该手机号已绑定其他微信账号')
  if (!binding.data) {
    // 绑定记录不存在时直接 upsert，避免 add 回退造成重复 _id 写入
    await bindings.doc(phone).set({ data: { openid, boundAt: now } })
  }
  await codes.doc(phone).remove().catch(() => {})
  return { success: true, data: await upsertUser(context, openid, 'phone', { phone, nicknameConsent: true }) }
}

module.exports = {
  login,
  sendPhoneCode,
  loginByPhone,
  USERS,
  PHONE_CODES,
  PHONE_BINDINGS,
  CODE_TTL_MS,
  RESEND_INTERVAL_MS,
  NICKNAME_MAX_CHARS,
  maskPhone,
  hashCode,
  sanitizeNickname
}
