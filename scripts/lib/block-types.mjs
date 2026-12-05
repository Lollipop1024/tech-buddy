'use strict'
/**
 * 内容块类型注册表（构建期与本机控制台共用）。
 *
 * 这是「新增内容类型不改解析器」的关键：解析器只识别通用的 `::: <type> {meta}` 容器语法，
 * 把 `<type>` 当成不透明字符串，不内嵌任何业务分支。本模块集中声明已知类型的元数据约束，
 * 供控制台上传校验与构建报告使用；未知类型只告警放行，不阻断发布，
 * 端上遇到未知类型按 body 原文回退渲染。
 *
 * 注意：追问（followup）的语义是「解释性 prose 的深入补充」，
 * 不引入题型、选项、判分或组卷概念（AGENTS.md §16.3）。
 */

/** 单个 meta 属性的校验规则 */
const STRING_RULE = { kind: 'string', maxLength: 200 }
const NUMBER_RULE = { kind: 'number', min: 0, max: 9999 }

/**
 * 已知块类型表。
 * key 即 Markdown 标记里的 `<type>`（大小写敏感，建议小写短横线风格）。
 */
export const BLOCK_TYPES = Object.freeze({
  /** 默认正文块：无标记的内容与无 `:::` 包裹的正文都归入此类型 */
  body: {
    label: '正文',
    collapsible: false,
    metaSchema: {}
  },
  /** 追问块：标题由 meta.title 提供，body 是追问的解释性答案 */
  followup: {
    label: '追问',
    collapsible: true,
    metaSchema: {
      title: { ...STRING_RULE, required: true, maxLength: 100 },
      level: { ...NUMBER_RULE, optional: true }
    }
  }
})

/** 已知类型 ID 列表，供控制台展示可选标记 */
export const KNOWN_BLOCK_TYPES = Object.freeze(Object.keys(BLOCK_TYPES))

/**
 * 判断类型是否已在注册表登记。
 * @param {string} type - 块类型标签
 * @returns {boolean} 是否已登记
 */
export function isKnownBlockType(type) {
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(BLOCK_TYPES, type)
}

/**
 * 解析 `::: <type> {meta}` 中的 meta 字符串。
 * 支持两种写法：标准 JSON 对象，或 `key="value" key=123` 的轻量写法。
 * 解析失败时返回空对象，由校验阶段报告告警而非直接抛错。
 * @param {string} raw - 花括号内的原始文本，可为空
 * @returns {Record<string, string|number|boolean>} 解析出的元数据
 */
export function parseBlockMeta(raw) {
  const text = String(raw || '').trim()
  if (!text) return {}
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return pickSimpleValues(parsed)
      }
    } catch {
      // JSON 解析失败时降级到轻量写法，不在此处抛错。
    }
  }
  const meta = {}
  // 轻量写法：`key="值"`、`key='值'` 或 `key=123`；值内不含引号。
  const pattern = /([A-Za-z][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/g
  let match = pattern.exec(text)
  while (match) {
    const key = match[1]
    const rawValue = match[2] ?? match[3] ?? match[4]
    if (rawValue === 'true') meta[key] = true
    else if (rawValue === 'false') meta[key] = false
    else if (/^-?\d+(?:\.\d+)?$/.test(rawValue)) meta[key] = Number(rawValue)
    else meta[key] = rawValue
    match = pattern.exec(text)
  }
  return meta
}

/** 只保留字符串/数字/布尔三类简单值，避免把嵌套对象带进端上渲染层 */
function pickSimpleValues(source) {
  const result = {}
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      result[key] = value
    }
  }
  return result
}

/**
 * 校验块的 meta 是否符合注册表声明。
 * @param {string} type - 块类型标签
 * @param {Record<string, unknown>} meta - 已解析的元数据
 * @returns {{ valid: boolean, errors: string[] }} 校验结果
 */
export function validateBlockMeta(type, meta) {
  const definition = BLOCK_TYPES[type]
  const errors = []
  if (!definition) return { valid: true, errors: [] }
  for (const [key, rule] of Object.entries(definition.metaSchema)) {
    const value = meta?.[key]
    if (value === undefined || value === null || value === '') {
      if (rule.required) errors.push(`缺少必填属性 ${key}`)
      continue
    }
    if (typeof value !== rule.kind) {
      errors.push(`${key} 应为 ${rule.kind}`)
      continue
    }
    if (typeof value === 'string' && value.length > rule.maxLength) {
      errors.push(`${key} 超过 ${rule.maxLength} 字`)
    }
    if (typeof value === 'number' && (value < rule.min || value > rule.max)) {
      errors.push(`${key} 超出 ${rule.min}~${rule.max} 范围`)
    }
  }
  return { valid: errors.length === 0, errors }
}
