'use strict'
/**
 * 反馈 Webhook 通知：把新反馈即时推送到开发者群机器人（企业微信 / 飞书）。
 *
 * 触发方式：由 actions/feedback.js 的 submitFeedback 在落库成功后同步调用，
 *            不经过云函数定时器；未配置 FEEDBACK_WEBHOOK_URL 时静默跳过。
 * 入参 schema：notifyWebhook(item) - item 为已落库的反馈记录，
 *              需含 id / category / description / createdAt，可选 entryTitle / contact。
 * 出参 schema：{ skipped:true } | { sent:true } | { sent:false, status?:number, error?:boolean }
 *
 * 设计约束：
 * - 与邮件推送（notify.js）完全独立：邮件默认关闭且需 5 个 SMTP 变量，
 *   Webhook 只需 1 个机器人地址，便于开发者零成本接入；
 * - 任何失败只记日志，不改变反馈提交成功的结果；
 * - 联系方式默认不进群消息，避免敏感信息扩散；截图只带张数，不带 fileID。
 */
const https = require('https')
const http = require('http')

/** 群消息内描述的最大长度，防止长文本刷屏 */
const MAX_DESCRIPTION = 200

const CATEGORY_LABELS = {
  content: '内容问题',
  feature: '功能建议',
  ui: '界面体验',
  other: '其他'
}

/**
 * 读取 Webhook 配置；地址只从环境变量取，不打印、不返回客户端。
 * @returns {{url:string, type:string}} 归一化配置
 */
function getWebhookConfig() {
  return {
    url: (process.env.FEEDBACK_WEBHOOK_URL || '').trim(),
    // wecom 企业微信（默认）/ feishu 飞书，两者消息体字段名不同
    type: (process.env.FEEDBACK_WEBHOOK_TYPE || 'wecom').trim().toLowerCase()
  }
}

/**
 * 北京时间格式化（云函数运行环境可能是 UTC，不依赖 process.env.TZ）。
 * @param {number} timestamp - Unix 毫秒
 * @returns {string} YYYY-MM-DD HH:mm
 */
function formatBeijingTime(timestamp) {
  const date = new Date(timestamp + 8 * 60 * 60 * 1000)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
}

/**
 * 构造群机器人消息体：不同平台仅外层字段名不同，正文一致。
 * @param {object} item - 已落库的反馈记录
 * @param {object} config - getWebhookConfig 的结果
 * @returns {object} 可直接 POST 的 JSON
 */
function buildPayload(item, config) {
  const label = CATEGORY_LABELS[item.category] || item.category || '反馈'
  const description = String(item.description || '').slice(0, MAX_DESCRIPTION)
  const entryTitle = item.entryTitle ? `\n题目：${item.entryTitle}` : ''
  const content = [
    `【新反馈·${label}】${entryTitle}`,
    `描述：${description}`,
    `时间：${formatBeijingTime(item.createdAt || Date.now())}`,
    '请到管理台「反馈管理」查看并标记处理。'
  ].join('\n')
  return config.type === 'feishu'
    ? { msg_type: 'text', content: { text: content } }
    : { msgtype: 'text', text: { content } }
}

/**
 * 发送 JSON POST；使用 Node 内置模块，避免给云函数新增依赖。
 * @param {string} url - 机器人地址
 * @param {object} payload - buildPayload 的结果
 * @returns {Promise<{status:number, body:string}>} 响应摘要
 */
function postJson(url, payload) {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify(payload))
    const client = url.startsWith('https:') ? https : http
    const request = client.request(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': body.length },
        timeout: 5000
      },
      (response) => {
        let raw = ''
        response.on('data', (chunk) => { raw += chunk })
        response.on('end', () => resolve({ status: response.statusCode || 0, body: raw }))
      }
    )
    request.on('error', reject)
    request.on('timeout', () => request.destroy(new Error('webhook 请求超时')))
    request.write(body)
    request.end()
  })
}

/**
 * 新反馈入群通知：未配置地址时跳过；失败只告警，不阻断提交。
 * @param {object} item - 已落库的反馈记录
 * @returns {Promise<object>} 发送结果
 */
async function notifyWebhook(item) {
  const config = getWebhookConfig()
  if (!config.url) return { skipped: true }
  try {
    const response = await postJson(config.url, buildPayload(item, config))
    if (response.status >= 200 && response.status < 300) return { sent: true }
    console.warn('[feedback] webhook 返回非成功状态', response.status, String(response.body).slice(0, 200))
    return { sent: false, status: response.status }
  } catch (error) {
    console.warn('[feedback] webhook 发送失败', error && error.message)
    return { sent: false, error: true }
  }
}

module.exports = { notifyWebhook, buildPayload, formatBeijingTime, getWebhookConfig }
