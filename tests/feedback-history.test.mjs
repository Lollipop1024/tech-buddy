// 反馈历史运行时测试：用内存 storage 替身加载真实服务源码，
// 覆盖「提交后立即可见」「离线记录不被同步清空」两个此前只靠字符串断言未触达的行为。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import esbuild from 'esbuild'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const root = path.resolve(import.meta.dirname, '..')
const source = fs.readFileSync(path.join(root, 'src/services/feedback.ts'), 'utf8')

/**
 * 在隔离上下文里加载反馈服务：Taro storage 用 Map 替代，云函数用可控替身。
 * @returns {{service:object, storage:Map, state:object}} 服务模块与可切换的云函数状态
 */
function loadService() {
  const storage = new Map()
  const state = { cloudResult: null, myFeedbackResult: { items: [], total: 0 }, cloudError: null }
  const taro = {
    getStorageSync: (key) => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: (key) => storage.delete(key)
  }
  const code = esbuild.transformSync(source, { loader: 'ts', format: 'cjs', target: 'node18' }).code
  const module = { exports: {} }
  const sandbox = {
    module,
    exports: module.exports,
    console: { warn() {}, info() {}, debug() {} },
    require: (id) => {
      if (id === '@tarojs/taro') return taro
      if (id === './cloud') {
        return {
          callCloud: async (action) => {
            if (state.cloudError) throw state.cloudError
            // 自查接口返回 { items, total }；提交接口直接返回记录本身
            return action === 'getMyFeedback' ? state.myFeedbackResult : state.cloudResult
          }
        }
      }
      throw new Error(`未预期的依赖 ${id}`)
    },
    Buffer,
    Date,
    Math,
    JSON
  }
  vm.runInNewContext(code, sandbox, { filename: 'feedback.ts' })
  return { service: module.exports, storage, state }
}

/** 云端返回的权威记录 */
const cloudItem = () => ({
  id: 'cloud-1',
  category: 'content',
  description: '首屏加载很慢，希望补充说明定位思路',
  contact: '',
  status: 'pending',
  note: '',
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
  images: []
})

test('提交成功后镜像立即可读回，历史不再为空', async () => {
  const { service, state } = loadService()
  state.cloudResult = cloudItem()
  const item = await service.submitFeedback({
    category: 'content',
    description: '首屏加载很慢，希望补充说明定位思路',
    contact: ''
  })
  assert.equal(item.id, 'cloud-1')
  const history = service.loadFeedback()
  assert.equal(history.length, 1, '写数组读拒数组会让历史恒空')
  assert.equal(history[0].id, 'cloud-1')
  assert.equal(history[0].source, 'cloud')
})

test('离线暂存记录可独立读回，且同步云端时不被静默丢弃', async () => {
  const { service, state } = loadService()
  state.cloudError = new Error('offline')
  await service.submitFeedback({
    category: 'ui',
    description: '离线时提交的一条界面反馈记录',
    contact: ''
  })
  const offline = service.loadFeedback()
  assert.equal(offline.length, 1)
  assert.equal(offline[0].source, 'local', '云端失败应标记为本机暂存')

  state.cloudError = null
  state.myFeedbackResult = { items: [cloudItem()], total: 1 }
  const merged = await service.refreshFeedback()
  assert.equal(merged.length, 2, '按 id 合并的基线应含本机离线记录')
  assert.ok(merged.some((item) => item.source === 'local'), '离线记录被云端同步清空')
  assert.ok(merged.some((item) => item.id === 'cloud-1'))
})

test('镜像最多保留上限条数且按时间倒序', async () => {
  const { service, state } = loadService()
  state.cloudResult = cloudItem()
  for (let index = 0; index < service.MAX_FEEDBACK + 3; index += 1) {
    await service.submitFeedback({
      category: 'other',
      description: `第 ${index} 条反馈描述内容足够长`,
      contact: ''
    })
  }
  const history = service.loadFeedback()
  assert.equal(history.length, service.MAX_FEEDBACK)
  assert.ok(history[0].createdAt >= history[history.length - 1].createdAt)
})

test('Webhook 消息体兼容企业微信与飞书，且不含联系方式与超长正文', () => {
  const webhook = require('../cloudfunctions/admin/actions/webhook.js')
  const item = {
    category: 'content',
    description: 'x'.repeat(300),
    entryTitle: '首屏加载题',
    contact: '13800138000',
    createdAt: 1700000000000
  }
  const wecom = webhook.buildPayload(item, { type: 'wecom' })
  assert.equal(wecom.msgtype, 'text')
  assert.ok(wecom.text.content.includes('【新反馈·内容问题】'))
  assert.ok(!wecom.text.content.includes('13800138000'), '联系方式不应进入群消息')
  assert.ok(wecom.text.content.includes('x'.repeat(200)))
  assert.ok(!wecom.text.content.includes('x'.repeat(201)), '描述应截断防止刷屏')

  const feishu = webhook.buildPayload(item, { type: 'feishu' })
  assert.equal(feishu.msg_type, 'text')
  assert.ok(feishu.content.text.includes('首屏加载题'))
})

test('未配置 Webhook 地址时静默跳过，不产生网络请求', async () => {
  const webhook = require('../cloudfunctions/admin/actions/webhook.js')
  const previous = process.env.FEEDBACK_WEBHOOK_URL
  delete process.env.FEEDBACK_WEBHOOK_URL
  try {
    const result = await webhook.notifyWebhook({ category: 'content', description: '反馈内容' })
    assert.deepEqual(result, { skipped: true })
  } finally {
    if (previous !== undefined) process.env.FEEDBACK_WEBHOOK_URL = previous
  }
})
