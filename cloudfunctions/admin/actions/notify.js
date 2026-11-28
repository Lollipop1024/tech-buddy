'use strict'
/**
 * 反馈邮件推送：QQ 邮箱 SMTP + 免打扰时段 + 同题节流。
 *
 * 设计（docs/data-model.md §7.5）：
 * - submitFeedback 落库成功后调用 enqueue 入队，邮件失败不影响反馈提交；
 * - 免打扰时段内的反馈不即时发送，写入 feedback_notify_queue 等待定时 flush；
 * - 同一题目的反馈在固定窗口内合并，第一条即时发送，后续只累加计数，
 *   窗口结束后由定时触发器发一封汇总邮件。
 *
 * 时区：云函数运行环境可能是 UTC，所有时段计算统一按北京时间（UTC+8），
 * 通过 Date.now() + 偏移量后用 UTC 取值，禁止依赖 process.env.TZ。
 *
 * 隐私：联系方式按 FEEDBACK_MAIL_SHOW_CONTACT 决定是否进正文；
 * 截图只写张数，fileID 与图片二进制不进邮件，保留管理台鉴权边界。
 */
const QUEUE_COLLECTION = 'feedback_notify_queue'
const TIMEZONE_OFFSET_MS = 8 * 60 * 60 * 1000
/** 汇总邮件最多展示的摘要条数，超出只给计数并引导到管理台 */
const MAX_MAIL_SUMMARIES = 3
const CATEGORY_LABELS = {
  content: '内容问题',
  feature: '功能建议',
  ui: '界面体验',
  other: '其他'
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

/**
 * 读取推送配置：敏感项只从环境变量取，不打印、不返回客户端。
 * @returns {object} 归一化后的配置对象
 */
function getConfig() {
  const to = (process.env.FEEDBACK_MAIL_TO || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  return {
    enabled: process.env.FEEDBACK_MAIL_ENABLED === '1',
    host: process.env.FEEDBACK_SMTP_HOST || 'smtp.qq.com',
    port: Number(process.env.FEEDBACK_SMTP_PORT) || 465,
    secure: process.env.FEEDBACK_SMTP_SECURE !== '0',
    user: process.env.FEEDBACK_SMTP_USER || '',
    pass: process.env.FEEDBACK_SMTP_PASS || '',
    from: process.env.FEEDBACK_MAIL_FROM || process.env.FEEDBACK_SMTP_USER || '',
    to,
    quietHours: process.env.FEEDBACK_QUIET_HOURS || '',
    throttleMinutes: clamp(Number(process.env.FEEDBACK_THROTTLE_MINUTES) || 30, 1, 1440),
    maxMerge: clamp(Number(process.env.FEEDBACK_THROTTLE_MAX_MERGE) || 20, 1, 100),
    showContact: process.env.FEEDBACK_MAIL_SHOW_CONTACT === '1'
  }
}

/** 配置是否齐全；缺项时静默跳过发送，业务提交不受影响 */
function isReady(config) {
  return Boolean(config.enabled && config.to.length && config.user && config.pass && config.from)
}

/**
 * 解析免打扰时段配置。
 * @param {string} raw - HH:mm-HH:mm，如 22:00-08:00；空或非法返回 null
 * @returns {{start:number,end:number,crossDay:boolean}|null} 分钟制时段
 */
function parseQuietHours(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const toMinutes = (hour, minute) => {
    const hourValue = Number(hour)
    const minuteValue = Number(minute)
    if (hourValue < 0 || hourValue > 23 || minuteValue < 0 || minuteValue > 59) return null
    return hourValue * 60 + minuteValue
  }
  const start = toMinutes(match[1], match[2])
  const end = toMinutes(match[3], match[4])
  // start === end 视为无效配置，避免「全天免打扰」这种歧义状态
  if (start === null || end === null || start === end) return null
  return { start, end, crossDay: start > end }
}

/**
 * 把时间戳换算为北京时间当天的分钟数（0-1439）。
 * @param {number} now - Unix 毫秒
 * @returns {number} 北京时间分钟数
 */
function beijingMinutes(now) {
  const shifted = new Date(now + TIMEZONE_OFFSET_MS)
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes()
}

/**
 * 判断时刻是否落在免打扰时段内。
 * @param {number} now - Unix 毫秒
 * @param {{start:number,end:number,crossDay:boolean}|null} quiet - 解析后的时段
 * @returns {boolean} 是否免打扰
 */
function isQuietHours(now, quiet) {
  if (!quiet) return false
  const minutes = beijingMinutes(now)
  // 跨天时段拆成 [start,24h) 与 [0,end) 两段，避免直接比较出现恒假
  return quiet.crossDay ? minutes >= quiet.start || minutes < quiet.end : minutes >= quiet.start && minutes < quiet.end
}

/** 按北京时间格式化 YYYY-MM-DD HH:mm */
function formatBeijingTime(timestamp) {
  const shifted = new Date((timestamp || Date.now()) + TIMEZONE_OFFSET_MS)
  const pad = (value) => String(value).padStart(2, '0')
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())} ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`
}

/**
 * 判定「同一主题」的键：题目反馈用 entryId，普通反馈用分类 + openid。
 * @param {object} item - 反馈记录，含 category / openid，可含 entryId
 * @returns {string} 稳定的 topicKey
 */
function topicKeyOf(item) {
  if (item.entryId) return `entry:${item.entryId}`
  return `general:${item.category || 'other'}:${item.openid || 'unknown'}`
}

/** HTML 转义，防止用户描述作为正文注入邮件客户端 */
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char])
}

/**
 * 构造邮件：单条即时邮件与窗口结束后的汇总邮件共用同一格式。
 * @param {object} params - 构造参数
 * @param {'single'|'aggregate'} params.mode - 单条 / 汇总
 * @param {string} params.topicTitle - 题目标题快照，无题目时为「通用反馈」
 * @param {string} params.category - 反馈分类
 * @param {number} params.count - 本窗口反馈总数
 * @param {object[]} params.summaries - 需要展示的摘要列表
 * @param {number} params.now - 当前时间戳
 * @param {object} params.config - 推送配置
 * @returns {{subject:string,text:string,html:string}} 邮件三要素
 */
function buildMail({ mode, topicTitle, category, count, summaries, now, config }) {
  const categoryLabel = CATEGORY_LABELS[category] || category || '其他'
  const title = topicTitle || '通用反馈'
  const aggregate = mode === 'aggregate'
  const subject = aggregate
    ? `[tech-buddy] 反馈汇总 · ${count} 条 · ${title}`
    : `[tech-buddy] 新反馈 · ${categoryLabel} · ${title}`

  // 汇总邮件只展示前 3 条摘要，其余用计数引导到管理台，避免邮件过大
  const visible = aggregate ? summaries.slice(0, MAX_MAIL_SUMMARIES) : summaries
  const textLines = [
    `[tech-buddy] ${aggregate ? '反馈汇总' : '新反馈'}`,
    `分类：${categoryLabel}`,
    `主题：${title}`,
    `本窗口反馈数：${count}`,
    ''
  ]
  const htmlRows = []
  for (const item of visible) {
    textLines.push(`— 反馈 ${item.id} · ${formatBeijingTime(item.createdAt)}`)
    textLines.push(`描述：${item.description}`)
    if (config.showContact && item.contact) textLines.push(`联系方式：${item.contact}`)
    if (item.images) textLines.push(`截图：${item.images} 张（请到管理台查看）`)
    textLines.push('')
    htmlRows.push(
      `<tr><th>反馈 ${escapeHtml(item.id)}</th><td>${formatBeijingTime(item.createdAt)}</td></tr>` +
      `<tr><td>描述</td><td>${escapeHtml(item.description)}</td></tr>` +
      (config.showContact && item.contact ? `<tr><td>联系方式</td><td>${escapeHtml(item.contact)}</td></tr>` : '') +
      (item.images ? `<tr><td>截图</td><td>${item.images} 张（请到管理台查看）</td></tr>` : '')
    )
  }
  if (count > visible.length) {
    const hidden = count - visible.length
    textLines.push(`另有 ${hidden} 条未在本邮件展示，请到管理台查看。`)
    htmlRows.push(`<tr><td>其余</td><td>另有 ${hidden} 条未展示，请到管理台查看</td></tr>`)
  }
  textLines.push('请到小程序 → 我的 → 管理台 → 反馈管理 查看截图并处理。')
  textLines.push(`发送时间：${formatBeijingTime(now)}`)

  const html = [
    '<div style="font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif;color:#1f2937;line-height:1.7">',
    `<h2 style="margin:0 0 12px;font-size:18px">[tech-buddy] ${aggregate ? '反馈汇总' : '新反馈'}</h2>`,
    `<p style="margin:0 0 12px">分类：${escapeHtml(categoryLabel)}　主题：${escapeHtml(title)}　本窗口共 ${count} 条</p>`,
    '<table style="width:100%;border-collapse:collapse;font-size:14px">',
    htmlRows.join(''),
    '</table>',
    '<p style="margin-top:16px">请到小程序 → 我的 → 管理台 → 反馈管理 查看截图并处理。</p>',
    `<p style="color:#9ca3af;font-size:12px">发送时间：${formatBeijingTime(now)}</p>`,
    '</div>'
  ].join('')

  return { subject, text: textLines.join('\n'), html }
}

/**
 * 发送邮件：nodemailer 延迟加载，未安装或网络失败时只记录日志并返回 false。
 * @param {object} config - 推送配置
 * @param {{subject:string,text:string,html:string}} mail - 邮件内容
 * @returns {Promise<boolean>} 是否发送成功
 */
async function sendMail(config, mail) {
  let nodemailer
  try {
    nodemailer = require('nodemailer')
  } catch (error) {
    console.warn('[notify] nodemailer 未安装，跳过邮件发送')
    return false
  }
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 5000
  })
  try {
    await transporter.sendMail({
      from: config.from,
      to: config.to.join(','),
      subject: mail.subject,
      text: mail.text,
      html: mail.html
    })
    return true
  } catch (error) {
    // 不打印 SMTP 密码与收件地址，只保留错误摘要便于排查
    console.warn('[notify] 邮件发送失败', error && error.message)
    return false
  } finally {
    transporter.close()
  }
}

/**
 * 反馈提交后入队：同题窗口内累加，新窗口在免打扰时延迟、否则即时发一条。
 * 所有异常由调用方 try/catch 兜底，本函数不阻断反馈提交主流程。
 * @param {object} context - 云函数上下文，含 db 与 actions.ensureCollections
 * @param {object} item - 已落库的反馈记录
 * @returns {Promise<object>} 入队结果，含 skipped / queued / sent 标记
 */
async function enqueue(context, item) {
  const config = getConfig()
  if (!isReady(config)) return { skipped: true }

  const now = Date.now()
  const topicKey = topicKeyOf(item)
  const quiet = parseQuietHours(config.quietHours)
  const inQuiet = isQuietHours(now, quiet)
  await context.actions.ensureCollections(context.db, [QUEUE_COLLECTION])
  const collection = context.db.collection(QUEUE_COLLECTION)

  const summary = {
    id: item.id,
    description: item.description,
    createdAt: item.createdAt || now,
    contact: config.showContact ? (item.contact || '') : '',
    images: Array.isArray(item.images) ? item.images.length : 0,
    notified: false
  }

  const found = await collection
    .where({ topicKey, status: 'pending' })
    .orderBy('createdAt', 'desc')
    .limit(1)
    .get()
  const existing = (found.data || [])[0]

  // 窗口内同题：只累加计数与摘要，不另发邮件，避免刷屏
  if (existing && typeof existing.windowEndsAt === 'number' && existing.windowEndsAt > now) {
    await collection.doc(existing._id).update({
      data: {
        count: (existing.count || 1) + 1,
        summaries: [...(existing.summaries || []), summary].slice(-config.maxMerge),
        updatedAt: now
      }
    })
    return { queued: true, coalesced: true, topicKey }
  }

  const record = {
    topicKey,
    topicTitle: item.entryTitle || '通用反馈',
    category: item.category,
    count: 1,
    summaries: [summary],
    firstAt: now,
    windowEndsAt: now + config.throttleMinutes * 60 * 1000,
    status: 'pending',
    attempts: 0,
    createdAt: now,
    updatedAt: now
  }
  const added = await collection.add({ data: record })
  record._id = added._id

  // 免打扰时段内不即时发，等待定时器在时段结束后汇总
  if (inQuiet) return { queued: true, quiet: true, topicKey }

  const mail = buildMail({
    mode: 'single',
    topicTitle: record.topicTitle,
    category: record.category,
    count: 1,
    summaries: record.summaries,
    now,
    config
  })
  const sent = await sendMail(config, mail)
  if (sent) {
    summary.notified = true
    await collection.doc(record._id).update({
      data: { summaries: record.summaries, immediateSent: true, updatedAt: now }
    })
  }
  return { queued: true, sent, topicKey }
}

/**
 * 定时 flush：扫描窗口已结束的 pending 队列，把未通知的摘要合并成一封邮件。
 * 发送失败保留 pending 等待重试，连续 3 次失败标记 failed 防止无限重试。
 * @param {object} context - 云函数上下文
 * @returns {Promise<object>} 处理结果统计
 */
async function flush(context) {
  const config = getConfig()
  if (!isReady(config)) return { skipped: true }
  await context.actions.ensureCollections(context.db, [QUEUE_COLLECTION])
  const now = Date.now()
  const collection = context.db.collection(QUEUE_COLLECTION)

  const found = await collection.where({ status: 'pending' }).limit(200).get()
  // 不依赖 db.command：简单过滤即可，同时保持测试替身可用
  const due = (found.data || []).filter((row) => typeof row.windowEndsAt === 'number' && row.windowEndsAt <= now)
  let sentCount = 0
  let failedCount = 0

  for (const row of due) {
    const pendingSummaries = (row.summaries || []).filter((item) => !item.notified)
    if (pendingSummaries.length) {
      const mail = buildMail({
        mode: 'aggregate',
        topicTitle: row.topicTitle,
        category: row.category,
        count: row.count || pendingSummaries.length,
        summaries: pendingSummaries,
        now,
        config
      })
      const sent = await sendMail(config, mail)
      if (!sent) {
        const attempts = (row.attempts || 0) + 1
        const nextStatus = attempts >= 3 ? 'failed' : 'pending'
        await collection.doc(row._id).update({ data: { attempts, status: nextStatus, updatedAt: now } })
        console.warn('[notify] 汇总邮件发送失败', row.topicKey, attempts)
        failedCount += 1
        continue
      }
      sentCount += 1
    }
    await collection.doc(row._id).update({ data: { status: 'sent', sentAt: now, updatedAt: now } })
  }

  return { due: due.length, sent: sentCount, failed: failedCount }
}

module.exports = {
  enqueue,
  flush,
  getConfig,
  isReady,
  parseQuietHours,
  beijingMinutes,
  isQuietHours,
  topicKeyOf,
  buildMail,
  QUEUE_COLLECTION
}
