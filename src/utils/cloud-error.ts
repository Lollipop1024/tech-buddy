/**
 * 云函数调用失败的可读化：把微信原始 errMsg 压成用户能看懂、且保留定位信息的中文提示。
 *
 * 为什么需要独立模块（纯函数，便于单测）：
 * 微信云开发的失败 errMsg 形如
 *   `cloud.callFunction:fail Error: errCode: -504002 functions execute fail | errMsg: Error: Cannot find module 'wx-server-sdk'`
 * 直接展示有两类问题：
 * 1. 冗长且含英文堆栈，终端用户看不懂（AGENTS.md §7.4）；
 * 2. **关键信息在尾部**：errCode 之后还有真正的失败原因，简单截断会把根因整段切掉，
 *    只剩「functions execute fail」这种无信息量的壳，排查时无从下手。
 *
 * 因此这里做「归类 + 保留根因」而不是简单截断。
 */

/** 失败原因分类 */
export type CloudFailureKind =
  /** 云开发初始化失败：环境不存在、当前账号无该环境权限或基础库不兼容，云端能力整体不可用 */
  | 'init'
  /** 云函数加载期失败：依赖缺失、代码语法错误、运行时版本不兼容 */
  | 'function-load'
  /** 云函数进程异常退出：加载期崩溃或未捕获异常，函数没能返回任何结果 */
  | 'function-crash'
  /** 云函数执行期失败：业务逻辑抛错（平台会正常返回 success:false） */
  | 'function-execute'
  /** 调用超时 */
  | 'timeout'
  /** 登录态缺失或失效 */
  | 'unauthorized'
  /** 网络不可达 */
  | 'network'
  /** 权限不足（云函数拒绝了本次调用） */
  | 'forbidden'
  /** 未知失败 */
  | 'unknown'

/** 错误文案中保留的根因片段长度 */
const REASON_MAX_LENGTH = 60

/**
 * 从微信原始 errMsg 中抽出「真正的失败原因」片段。
 *
 * 微信把根因放在 `errMsg:` 之后；先取该段，再剔除与根因无关的噪音：
 * - 文档链接（https://docs.cloudbase.net/...）：纯噪音，会挤占根因的显示长度；
 * - callId（(callId: xxx)）：仅开发排查用，不属于根因；
 * - trace（(trace: ... start->... end)）：调用链轨迹，同样是噪音。
 *
 * @param raw - 原始错误文本
 * @returns 根因片段（已去除换行、多余空白与上述噪音）
 */
export function extractFailureReason(raw: string): string {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  // errMsg: 可能出现多次（如外层包装 + 内层原因），取最后一段：内层才是根因。
  const marker = 'errMsg:'
  const index = text.lastIndexOf(marker)
  let reason = index < 0 ? text : text.slice(index + marker.length).trim()
  if (!reason) reason = text
  // 剔除噪音片段。trace 片段可能因日志被截断而没有闭合括号，故末位括号可选。
  reason = reason
    .replace(/\(trace:[^)]*\)?/g, ' ')
    .replace(/\(callId:[^)]*\)?/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return reason || text
}

/**
 * 判定失败原因分类。
 *
 * 分类依据（按判别力从强到弱）：
 * - `云开发初始化失败` → 初始化阶段失败（cloud.ts 在 init 抛错后快速失败时使用该文案）；
 * - `Cannot find module` / `Runtime.ImportModuleError` → 加载期失败（依赖缺失）；
 * - `code exit unexpected` → 进程异常退出（加载期崩溃，函数根本没跑起来）；
 * - `Timeout` / `timeout` → 超时；
 * - `request:fail` / `network` → 网络不可达；
 * - `not authorized` / `unauthorized` / `permission denied` → 登录态或权限问题；
 * - `functions execute fail` → 云函数侧失败，具体细分交给根因片段判断。
 *
 * @param raw - 原始错误文本
 * @returns 失败分类
 */
export function classifyCloudFailure(raw: string): CloudFailureKind {
  const text = String(raw ?? '').toLowerCase()
  if (!text) return 'unknown'
  // 初始化失败由 cloud.ts 主动抛出，固定文案是唯一判别依据，需先于其它分类匹配
  if (text.includes('云开发初始化失败')) return 'init'
  if (text.includes('cannot find module') || text.includes('importmoduleerror')) return 'function-load'
  // 进程异常退出：加载期崩溃（如依赖用了新语法导致 SyntaxError）最常见
  if (text.includes('code exit unexpected')) return 'function-crash'
  if (text.includes('timeout') || text.includes('timed out')) return 'timeout'
  if (text.includes('request:fail') || text.includes('network error') || text.includes('enotfound')) return 'network'
  if (
    text.includes('not authorized') ||
    text.includes('unauthorized') ||
    text.includes('permission denied') ||
    text.includes('forbidden')
  ) return 'forbidden'
  if (text.includes('functions execute fail')) return 'function-execute'
  return 'unknown'
}

/**
 * 把微信原始错误转成中文提示。
 *
 * 设计约束：
 * - 面向用户的文案不暴露堆栈，但必须包含「可操作的下一步」（AGENTS.md §7.4）；
 * - 同时保留一段可复制的诊断信息（含错误码），便于用户反馈时定位；
 * - 根因片段不能被截断丢弃：加载期失败要明确提示「云函数需要重新部署」。
 * @param raw - 原始错误文本（Error.message 或 errMsg）
 * @returns 中文提示文案
 */
export function describeCloudFailure(raw: string): string {
  const reason = extractFailureReason(raw)
  const kind = classifyCloudFailure(raw)
  const code = extractErrorCode(raw)

  switch (kind) {
    case 'init':
      // 初始化失败不是单个函数的问题：重新部署无效，只能在开发者工具核对环境与账号权限。
      return `云开发初始化失败，云端功能不可用。请在微信开发者工具打开「云开发」确认环境 ${reason.slice(0, REASON_MAX_LENGTH) || '存在且当前账号有权限'}，期间将使用本机数据`
    case 'function-load':
      // 依赖缺失/加载崩溃：唯一有效动作是重新上传部署云函数。
      return `云函数加载失败（${code}），需在微信开发者工具重新上传部署 admin 云函数。原因：${reason.slice(0, REASON_MAX_LENGTH)}`
    case 'function-crash':
      // 进程异常退出：函数没能返回任何结果，多为加载期崩溃（依赖与运行时不兼容）。
      return `云函数进程异常退出（${code}），通常是依赖与云端 Node 运行时不兼容，需重新部署云函数。原因：${reason.slice(0, REASON_MAX_LENGTH)}`
    case 'timeout':
      return `云函数执行超时（${code}），请稍后重试或缩小同步范围。原因：${reason.slice(0, REASON_MAX_LENGTH)}`
    case 'unauthorized':
    case 'forbidden':
      return `云函数拒绝了本次调用（${code}），请重新登录后再试。原因：${reason.slice(0, REASON_MAX_LENGTH)}`
    case 'network':
      return `网络异常，无法连接云端（${code}），请检查网络后重试`
    case 'function-execute':
      return `云函数执行失败（${code}）。原因：${reason.slice(0, REASON_MAX_LENGTH)}`
    default:
      return `同步失败（${code}）。原因：${reason.slice(0, REASON_MAX_LENGTH)}`
  }
}

/**
 * 提取错误码（如 -504002）；没有时返回 '未知错误码'。
 * @param raw - 原始错误文本
 * @returns 错误码字符串
 */
export function extractErrorCode(raw: string): string {
  const match = String(raw ?? '').match(/errCode:\s*(-?\d+)/i)
  return match ? match[1] : '未知错误码'
}
