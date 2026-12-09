// 登录云函数契约：微信登录、验证码下发/校验、一号一账户绑定与开发态提示。
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const actions = require(path.join(import.meta.dirname, '../cloudfunctions/admin/actions/auth.js'))

// 开发态：未配置短信网关时验证码随出参返回，便于断言全流程
process.env.SMS_WEBHOOK_URL = ''
process.env.SMS_DEV_MODE = '1'
process.env.ADMIN_DEV_BYPASS = '1'

/**
 * 云数据库替身：每个集合独立 Map，doc 支持 get/set/update/remove。
 * @param openid - 当前云上下文身份
 * @param shared - 复用的集合表，用于模拟「同一云端、不同微信身份」
 */
function fakeContext(openid = 'user-1', shared = null) {
  const collections = shared ?? new Map()
  const getStore = (name) => {
    if (!collections.has(name)) collections.set(name, new Map())
    return collections.get(name)
  }
  return {
    collections,
    cloud: { getWXContext: () => ({ OPENID: openid }) },
    db: {
      collection: (name) => {
        const store = getStore(name)
        return {
          doc: (id) => ({
            get: async () => ({ data: store.get(id) || null }),
            set: async ({ data }) => { store.set(id, { ...data, _id: id }) },
            update: async ({ data }) => {
              if (store.has(id)) store.set(id, { ...store.get(id), ...data })
            },
            remove: async () => { store.delete(id) }
          }),
          add: async ({ data }) => {
            if (!store.has(data._id)) store.set(data._id, data)
            return { _id: data._id }
          }
        }
      },
      createCollection: async (name) => {
        if (collections.has(name)) throw new Error('collection already exists')
        collections.set(name, new Map())
      }
    },
    actions: {
      ensureCollections: async (db, names) => {
        for (const name of names) {
          try {
            await db.createCollection(name)
          } catch (error) {
            if (!/exist/i.test(error.message)) throw error
          }
        }
      }
    }
  }
}

/** 走一遍发送验证码，返回明文（仅开发态可得） */
async function sendCode(ctx, phone = '13800138000') {
  const result = await actions.sendPhoneCode({ phone }, ctx)
  assert.equal(result.success, true)
  assert.equal(result.data.devCode.length, 6)
  return result.data.devCode
}

test('微信登录按服务端 openid 建账户，重复登录幂等', async () => {
  const ctx = fakeContext('user-1')
  const first = await actions.login({ code: 'wx-code-1' }, ctx)
  assert.equal(first.data.openid, 'user-1')
  assert.equal(first.data.phone, null)
  assert.equal(first.data.phoneBound, false)
  assert.deepEqual(first.data.loginMethods, ['wechat'])
  assert.equal(first.data.nicknameConsent, true, '默认应放行同步')

  const createdAt = ctx.collections.get('users').get('user-1').createdAt
  await actions.login({ code: 'wx-code-2' }, ctx)
  assert.equal(ctx.collections.get('users').size, 1)
  assert.equal(ctx.collections.get('users').get('user-1').createdAt, createdAt)
})

test('缺少 code 或 openid 时登录被拒绝', async () => {
  await assert.rejects(() => actions.login({}, fakeContext()), /微信授权失败/)
  await assert.rejects(() => actions.login({ code: 'x' }, fakeContext('')), /微信客户端/)
})

test('微信昵称落库并回传；超长按码点截断，空值保留已有昵称', async () => {
  const ctx = fakeContext('user-1')
  const first = await actions.login({ code: 'wx-1', nickname: '  小ethereal备考者  ' }, ctx)
  assert.equal(first.data.nickname, '小ethereal备考者')
  assert.equal(ctx.collections.get('users').get('user-1').nickname, '小ethereal备考者')

  // 20 个码点上限；emoji 不能被截成半个代理对
  const longName = '😀'.repeat(25)
  const truncated = await actions.login({ code: 'wx-2', nickname: longName }, ctx)
  assert.equal(truncated.data.nickname, '😀'.repeat(20))
  assert.equal(Array.from(actions.sanitizeNickname(longName)).length, 20)

  // 手机号登录不带昵称，不能把已有昵称抹掉
  const code = await sendCode(ctx)
  const bound = await actions.loginByPhone({ phone: '13800138000', code }, ctx)
  assert.equal(bound.data.nickname, '😀'.repeat(20))
})

test('跳过昵称授权后账户标记不同步；再次同意可恢复；手机号登录恒放行', async () => {
  const ctx = fakeContext('user-1')
  const skipped = await actions.login({ code: 'wx-1', nicknameConsent: false }, ctx)
  assert.equal(skipped.data.nicknameConsent, false)
  assert.equal(ctx.collections.get('users').get('user-1').nicknameConsent, false)

  // 从「我的」页补授权：同一 openid 再次登录并同意，授权状态恢复
  const granted = await actions.login({ code: 'wx-2', nickname: '小面试备考者', nicknameConsent: true }, ctx)
  assert.equal(granted.data.nicknameConsent, true)
  assert.equal(granted.data.nickname, '小面试备考者')

  const phoneCtx = fakeContext('user-2')
  const code = await sendCode(phoneCtx)
  const bound = await actions.loginByPhone({ phone: '13800138000', code }, phoneCtx)
  assert.equal(bound.data.nicknameConsent, true, '手机号登录不要求昵称授权')
})

test('账户写入只用 doc().set 的 upsert，不回退 add（避免 -502001 重复写）', async () => {
  const ctx = fakeContext('user-1')
  let addCalls = 0
  const originalCollection = ctx.db.collection
  ctx.db.collection = (name) => {
    const collection = originalCollection(name)
    return { ...collection, add: async (...args) => { addCalls += 1; return collection.add(...args) } }
  }
  await actions.login({ code: 'wx-1' }, ctx)
  await actions.login({ code: 'wx-2' }, ctx)
  assert.equal(addCalls, 0)
  assert.equal(ctx.collections.get('users').size, 1)
})

test('验证码只以哈希落库，重发有冷却且手机号格式受校验', async () => {
  const ctx = fakeContext()
  const phone = '13800138000'
  const code = await sendCode(ctx, phone)
  const record = ctx.collections.get('phone_codes').get(phone)
  assert.equal(record.codeHash, actions.hashCode(phone, code))
  assert.notEqual(record.codeHash, code)
  assert.equal(record.dailyCount, 1)
  await assert.rejects(() => actions.sendPhoneCode({ phone }, ctx), /频繁/)
  await assert.rejects(() => actions.sendPhoneCode({ phone: '12345' }, ctx), /格式不正确/)
})

test('验证码登录：错误码累加锁定、正确码绑定后即失效', async () => {
  const ctx = fakeContext()
  const phone = '13800138000'
  const code = await sendCode(ctx, phone)
  const wrong = code === '000000' ? '111111' : '000000'
  await assert.rejects(() => actions.loginByPhone({ phone, code: wrong }, ctx), /验证码错误/)
  assert.equal(ctx.collections.get('phone_codes').get(phone).attempts, 1)

  const bound = await actions.loginByPhone({ phone, code }, ctx)
  assert.equal(bound.data.phone, '138****8000')
  assert.equal(bound.data.phoneBound, true)
  assert.deepEqual(bound.data.loginMethods, ['phone'])
  assert.equal(ctx.collections.get('phone_bindings').get(phone).openid, 'user-1')
  assert.equal(ctx.collections.get('phone_codes').has(phone), false, '验证码应一次性消费')

  // 复用已消费的验证码失败；后续微信登录仍能看到已绑定的脱敏号码
  await assert.rejects(() => actions.loginByPhone({ phone, code }, ctx), /重新获取/)
  const again = await actions.login({ code: 'wx-again' }, ctx)
  assert.equal(again.data.phone, '138****8000')
  assert.deepEqual(again.data.loginMethods, ['phone', 'wechat'])
})

test('一号一账户：手机号已绑其它 openid 时拒绝', async () => {
  const ctx = fakeContext('user-1')
  const code = await sendCode(ctx)
  await actions.loginByPhone({ phone: '13800138000', code }, ctx)

  // 复用同一份集合表：不同 openid 看到的是同一个云端绑定记录
  const other = fakeContext('user-2', ctx.collections)
  const otherCode = await sendCode(other)
  await assert.rejects(
    () => actions.loginByPhone({ phone: '13800138000', code: otherCode }, other),
    /已绑定其他微信账号/
  )
})

test('验证码过期与尝试次数上限都有明确提示', async () => {
  const expired = fakeContext()
  const phoneA = '13800138001'
  const codeA = await sendCode(expired, phoneA)
  expired.collections.get('phone_codes').get(phoneA).expiresAt = Date.now() - 1
  await assert.rejects(() => actions.loginByPhone({ phone: phoneA, code: codeA }, expired), /已过期/)

  const locked = fakeContext()
  const phoneB = '13800138002'
  const codeB = await sendCode(locked, phoneB)
  locked.collections.get('phone_codes').get(phoneB).attempts = 5
  await assert.rejects(() => actions.loginByPhone({ phone: phoneB, code: codeB }, locked), /错误次数过多/)
})

test('生产环境未配置短信网关时直接报错，不静默丢失验证码', async () => {
  const backup = {
    NODE_ENV: process.env.NODE_ENV,
    ADMIN_DEV_BYPASS: process.env.ADMIN_DEV_BYPASS,
    SMS_DEV_MODE: process.env.SMS_DEV_MODE
  }
  process.env.NODE_ENV = 'production'
  process.env.ADMIN_DEV_BYPASS = '0'
  process.env.SMS_DEV_MODE = '0'
  try {
    await assert.rejects(
      () => actions.sendPhoneCode({ phone: '13900139000' }, fakeContext()),
      /短信服务未配置/
    )
  } finally {
    for (const [key, value] of Object.entries(backup)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})
