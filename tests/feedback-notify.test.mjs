// 反馈邮件推送契约测试：QQ SMTP 配置、免打扰时段、同题节流与定时汇总。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const notify = require('../cloudfunctions/admin/actions/notify.js')

const ENV_KEYS = [
  'FEEDBACK_MAIL_ENABLED',
  'FEEDBACK_SMTP_HOST',
  'FEEDBACK_SMTP_PORT',
  'FEEDBACK_SMTP_SECURE',
  'FEEDBACK_SMTP_USER',
  'FEEDBACK_SMTP_PASS',
  'FEEDBACK_MAIL_FROM',
  'FEEDBACK_MAIL_TO',
  'FEEDBACK_MAIL_SHOW_CONTACT',
  'FEEDBACK_QUIET_HOURS',
  'FEEDBACK_THROTTLE_MINUTES',
  'FEEDBACK_THROTTLE_MAX_MERGE'
]

/** 临时设置推送环境变量，返回还原函数，避免测试互相污染 */
function withEnv(values) {
  const saved = {}
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key]
    if (key in values) process.env[key] = values[key]
    else delete process.env[key]
  }
  return () => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
  }
}

/** 最小云数据库替身：支持 where/orderBy/limit/get 链与 add/doc.update */
function fakeContext(rows = []) {
  const chain = () => {
    let conditions = {}
    let orderField = ''
    let limitCount = 1000
    const api = {
      where: (cond) => { conditions = { ...conditions, ...cond }; return api },
      orderBy: (field) => { orderField = field; return api },
      limit: (count) => { limitCount = count; return api },
      get: async () => {
        let data = rows.filter((row) =>
          Object.entries(conditions).every(([key, value]) => row[key] === value)
        )
        if (orderField) data = data.slice().sort((a, b) => (b[orderField] || 0) - (a[orderField] || 0))
        return { data: data.slice(0, limitCount) }
      }
    }
    return api
  }
  return {
    cloud: {},
    db: {
      collection: () => ({
        add: async ({ data }) => {
          const id = `q-${rows.length}`
          rows.push({ _id: id, ...data })
          return { _id: id }
        },
        doc: (id) => ({
          update: async ({ data }) => {
            const index = rows.findIndex((row) => row._id === id)
            if (index >= 0) rows[index] = { ...rows[index], ...data }
            return { stats: { updated: 1 } }
          }
        }),
        where: (cond) => chain().where(cond),
        orderBy: (field) => chain().orderBy(field),
        limit: (count) => chain().limit(count),
        get: () => chain().get()
      })
    },
    actions: { ensureCollections: async () => {} },
    rows
  }
}

const baseEnv = {
  FEEDBACK_MAIL_ENABLED: '1',
  FEEDBACK_SMTP_HOST: 'smtp.qq.com',
  FEEDBACK_SMTP_PORT: '465',
  FEEDBACK_SMTP_SECURE: '1',
  FEEDBACK_SMTP_USER: 'sender@qq.com',
  FEEDBACK_SMTP_PASS: 'auth-code',
  FEEDBACK_MAIL_FROM: 'sender@qq.com',
  FEEDBACK_MAIL_TO: 'dev@example.com',
  FEEDBACK_MAIL_SHOW_CONTACT: '1'
}

/** 构造一条已落库的反馈 */
function feedback(overrides = {}) {
  return {
    id: 'fb-1',
    entryId: 'entry-1',
    entryTitle: '请说明 AOP 的实现原理',
    category: 'content',
    description: '答案解析与题目不一致',
    contact: '13800000000',
    images: [],
    openid: 'user-1',
    createdAt: Date.now(),
    ...overrides
  }
}

test('免打扰时段解析支持跨天、当天与无效配置', () => {
  assert.deepEqual(notify.parseQuietHours('22:00-08:00'), { start: 1320, end: 480, crossDay: true })
  assert.deepEqual(notify.parseQuietHours('09:00-18:00'), { start: 540, end: 1080, crossDay: false })
  assert.equal(notify.parseQuietHours('08:00-08:00'), null)
  assert.equal(notify.parseQuietHours('bad'), null)
  assert.equal(notify.parseQuietHours(''), null)
})

test('时段判断按北京时间，跨天覆盖午夜两侧', () => {
  const quiet = notify.parseQuietHours('22:00-08:00')
  // 2026-11-28 14:00 UTC = 北京时间 22:00
  assert.equal(notify.beijingMinutes(Date.parse('2026-11-28T14:00:00Z')), 1320)
  assert.equal(notify.isQuietHours(Date.parse('2026-11-28T14:00:00Z'), quiet), true)
  // 北京时间次日 01:00 = UTC 17:00
  assert.equal(notify.isQuietHours(Date.parse('2026-11-28T17:00:00Z'), quiet), true)
  // 北京时间 09:00 = UTC 01:00，不在免打扰
  assert.equal(notify.isQuietHours(Date.parse('2026-11-28T01:00:00Z'), quiet), false)
  // 北京时间 21:59 = UTC 13:59，不在免打扰
  assert.equal(notify.isQuietHours(Date.parse('2026-11-28T13:59:00Z'), quiet), false)
  assert.equal(notify.isQuietHours(Date.now(), null), false)
})

test('同一主题按题目 ID 或分类加用户判定', () => {
  assert.equal(notify.topicKeyOf(feedback()), 'entry:entry-1')
  assert.equal(notify.topicKeyOf({ category: 'ui', openid: 'u2' }), 'general:ui:u2')
  assert.notEqual(notify.topicKeyOf({ category: 'ui', openid: 'u2' }), notify.topicKeyOf({ category: 'ui', openid: 'u3' }))
})

test('邮件含联系方式、字段齐全且用户描述被转义', () => {
  const restore = withEnv(baseEnv)
  try {
    const config = notify.getConfig()
    const mail = notify.buildMail({
      mode: 'single',
      topicTitle: '题目标题',
      category: 'content',
      count: 1,
      summaries: [{
        id: 'fb-1',
        description: '<script>alert(1)</script>',
        createdAt: Date.now(),
        contact: '13800000000',
        images: 2
      }],
      now: Date.now(),
      config
    })
    assert.ok(mail.subject.includes('题目标题'))
    assert.ok(mail.text.includes('联系方式：13800000000'))
    assert.ok(mail.text.includes('截图：2 张'))
    assert.ok(mail.html.includes('&lt;script&gt;'))
    assert.ok(!mail.html.includes('<script>'))
    assert.ok(mail.text.includes('管理台 → 反馈管理'))
  } finally {
    restore()
  }
})

test('关闭联系方式开关时正文只保留提示', () => {
  const restore = withEnv({ ...baseEnv, FEEDBACK_MAIL_SHOW_CONTACT: '0' })
  try {
    const mail = notify.buildMail({
      mode: 'single',
      topicTitle: '题目标题',
      category: 'content',
      count: 1,
      summaries: [{ id: 'fb-1', description: '描述', createdAt: Date.now(), contact: '13800000000', images: 0 }],
      now: Date.now(),
      config: notify.getConfig()
    })
    assert.ok(!mail.text.includes('13800000000'))
    assert.ok(!mail.html.includes('13800000000'))
  } finally {
    restore()
  }
})

test('汇总邮件最多展示三条摘要并提示其余条数', () => {
  const restore = withEnv(baseEnv)
  try {
    const summaries = Array.from({ length: 5 }, (_, index) => ({
      id: `fb-${index}`,
      description: `描述${index}`,
      createdAt: Date.now(),
      contact: '',
      images: 0
    }))
    const mail = notify.buildMail({
      mode: 'aggregate',
      topicTitle: '题目标题',
      category: 'content',
      count: 5,
      summaries,
      now: Date.now(),
      config: notify.getConfig()
    })
    assert.equal((mail.text.match(/— 反馈 /g) || []).length, 3)
    assert.ok(mail.text.includes('另有 2 条未在本邮件展示'))
  } finally {
    restore()
  }
})

test('同题窗口内反馈只累加计数，不生成新队列记录', async () => {
  const restore = withEnv(baseEnv)
  try {
    const ctx = fakeContext()
    await notify.enqueue(ctx, feedback({ id: 'fb-1' }))
    const result = await notify.enqueue(ctx, feedback({ id: 'fb-2', description: '第二条描述' }))
    assert.equal(result.coalesced, true)
    assert.equal(ctx.rows.length, 1)
    assert.equal(ctx.rows[0].count, 2)
    assert.equal(ctx.rows[0].summaries.length, 2)
  } finally {
    restore()
  }
})

test('免打扰时段内入队不即时发送', async () => {
  const restore = withEnv({ ...baseEnv, FEEDBACK_QUIET_HOURS: '00:00-23:59' })
  try {
    const ctx = fakeContext()
    const result = await notify.enqueue(ctx, feedback())
    assert.equal(result.quiet, true)
    assert.equal(result.sent, undefined)
    assert.equal(ctx.rows[0].status, 'pending')
  } finally {
    restore()
  }
})

test('未配置收件地址时跳过推送，不影响业务', async () => {
  const restore = withEnv({ ...baseEnv, FEEDBACK_MAIL_TO: '' })
  try {
    assert.equal(notify.isReady(notify.getConfig()), false)
    const ctx = fakeContext()
    const result = await notify.enqueue(ctx, feedback())
    assert.equal(result.skipped, true)
    assert.equal(ctx.rows.length, 0)
  } finally {
    restore()
  }
})

test('汇总发送失败保留 pending 并累加 attempts', async () => {
  const restore = withEnv(baseEnv)
  try {
    const now = Date.now()
    const ctx = fakeContext([{
      _id: 'q-1',
      topicKey: 'entry:entry-1',
      topicTitle: '题目标题',
      category: 'content',
      status: 'pending',
      windowEndsAt: now - 1000,
      count: 2,
      attempts: 0,
      summaries: [{ id: 'fb-1', description: '描述', createdAt: now, contact: '', images: 0, notified: false }]
    }])
    const result = await notify.flush(ctx)
    // nodemailer 未安装时发送返回 false，保留待重试
    assert.equal(result.failed, 1)
    assert.equal(ctx.rows[0].status, 'pending')
    assert.equal(ctx.rows[0].attempts, 1)
  } finally {
    restore()
  }
})

test('反馈落库后触发入队，且失败不影响提交结果', () => {
  const feedbackSource = read('cloudfunctions/admin/actions/feedback.js')
  assert.ok(feedbackSource.includes('notifyActions.enqueue'))
  assert.ok(feedbackSource.includes('邮件推送入队失败（不影响提交）'))
})

test('云函数入口识别 Timer 事件并转发汇总', () => {
  const source = read('cloudfunctions/admin/index.js')
  assert.ok(source.includes("event.Type === 'Timer'"))
  assert.ok(source.includes('notifyActions.flush'))
})

test('定时触发器与 nodemailer 依赖已配置', () => {
  const config = JSON.parse(read('cloudfunctions/admin/config.json'))
  assert.equal(config.triggers.length, 1)
  assert.equal(config.triggers[0].type, 'timer')
  assert.match(config.triggers[0].config, /^\S+ \S+ \S+ \S+ \S+ \S+ \S+$/)
  const pkg = JSON.parse(read('cloudfunctions/admin/package.json'))
  assert.ok(pkg.dependencies.nodemailer, '缺少 nodemailer 依赖')
})

test('数据模型沉淀邮件推送策略', () => {
  const doc = read('docs/data-model.md')
  assert.ok(doc.includes('### 7.5 邮件推送与推送策略'))
  for (const key of ['FEEDBACK_QUIET_HOURS', 'FEEDBACK_THROTTLE_MINUTES', 'FEEDBACK_THROTTLE_MAX_MERGE', 'FEEDBACK_MAIL_SHOW_CONTACT']) {
    assert.ok(doc.includes(key), `文档缺少配置项 ${key}`)
  }
  assert.ok(doc.includes('同一主题判定'))
  assert.ok(doc.includes('跨天'))
})
