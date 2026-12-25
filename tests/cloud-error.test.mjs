// 云函数失败文案可读化契约测试。
//
// 复现的原始缺陷：同步失败提示只有
//   `cloud.callFunction:fail Error: errCode: -504002 functions execute fail | errMsg:`
// 真正的失败原因（errMsg: 之后的内容）被 80 字符截断整段切掉，只剩无信息量的壳，
// 终端用户看不懂、开发者也定位不到根因。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import {
  classifyCloudFailure,
  describeCloudFailure,
  extractErrorCode,
  extractFailureReason
} from '../src/utils/cloud-error.ts'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('错误码被正确提取', () => {
  assert.equal(
    extractErrorCode('cloud.callFunction:fail Error: errCode: -504002 functions execute fail'),
    '-504002'
  )
  assert.equal(extractErrorCode('network error'), '未知错误码')
})

test('根因片段取 errMsg 之后的内容，不被前面的冗余前缀吞掉', () => {
  const raw =
    "cloud.callFunction:fail Error: errCode: -504002 functions execute fail | errMsg: Error: Cannot find module 'wx-server-sdk' at Function.Module._resolveFilename"
  const reason = extractFailureReason(raw)
  assert.ok(reason.includes('Cannot find module'), `根因被截断：${reason}`)
  assert.ok(reason.includes('wx-server-sdk'))
  assert.ok(!reason.includes('errCode'), '不应保留外层前缀')
})

test('多次出现 errMsg 时取最后一段（内层才是根因）', () => {
  const raw =
    "errMsg: Error: errCode: -504002 functions execute fail | errMsg: Error: Cannot find module 'wx-server-sdk'"
  assert.ok(extractFailureReason(raw).includes('wx-server-sdk'))
})

test('失败原因分类正确', () => {
  assert.equal(
    classifyCloudFailure("errMsg: Error: Cannot find module 'wx-server-sdk'"),
    'function-load'
  )
  assert.equal(classifyCloudFailure('errMsg: request timeout'), 'timeout')
  assert.equal(classifyCloudFailure('errMsg: request:fail invalid url'), 'network')
  assert.equal(classifyCloudFailure('errMsg: not authorized'), 'forbidden')
  assert.equal(
    classifyCloudFailure('errCode: -504002 functions execute fail | errMsg: Error: boom'),
    'function-execute'
  )
  assert.equal(classifyCloudFailure(''), 'unknown')
})

test('进程异常退出（145 code exit unexpected）单独归类', () => {
  // 用户实测上报的错误：函数进程直接崩溃退出，没能返回任何结果。
  // 与「执行期抛错」不同 —— 后者平台会正常返回 success:false 并留有业务日志。
  const raw =
    'cloud.callFunction:fail Error: errCode: -504002 functions execute fail | errMsg: 145 code exit unexpected 更多错误信息请访问：https://docs.cloudbase.net/error-code/basic/FUNCTIONS_EXECUTE_FAIL (callId: 1797935233679-0.39562960455002727) (trace: 18:27:13 start->18:27:16 normal poll->18:27:18 system error'
  assert.equal(classifyCloudFailure(raw), 'function-crash')
  const text = describeCloudFailure(raw)
  assert.ok(text.includes('145 code exit unexpected'), `提示丢失关键信息：${text}`)
  assert.ok(text.includes('-504002'))
  assert.ok(text.includes('重新部署'), '崩溃类失败应提示重新部署云函数')
})

test('根因片段剔除文档链接、callId 与 trace 噪音', () => {
  const raw =
    'errMsg: 145 code exit unexpected 更多错误信息请访问：https://docs.cloudbase.net/error-code/basic/FUNCTIONS_EXECUTE_FAIL (callId: 1797935233679-0.39562960455002727) (trace: 18:27:13 start->18:27:16 normal poll->18:27:18 system error'
  const reason = extractFailureReason(raw)
  assert.ok(reason.startsWith('145 code exit unexpected'), `根因应保留：${reason}`)
  assert.ok(!reason.includes('https://'), '文档链接应被剔除')
  assert.ok(!reason.includes('callId'), 'callId 应被剔除')
  assert.ok(!reason.includes('trace'), 'trace 应被剔除')
})

test('加载期失败提示保留根因并给出重新部署指引', () => {
  const raw =
    "cloud.callFunction:fail Error: errCode: -504002 functions execute fail | errMsg: Error: Cannot find module 'wx-server-sdk' at Function.Module._resolveFilename (module.js:538:15)"
  const text = describeCloudFailure(raw)
  assert.ok(text.includes('-504002'), '提示应含错误码')
  assert.ok(text.includes('Cannot find module'), `提示丢失根因：${text}`)
  assert.ok(text.includes('wx-server-sdk'), '提示应指明缺失的模块')
  assert.ok(text.includes('上传部署'), '加载期失败应提示重新部署云函数')
})

test('执行期失败提示保留根因', () => {
  const raw =
    'cloud.callFunction:fail Error: errCode: -504002 functions execute fail | errMsg: Error: 未登录，暂不可云同步'
  const text = describeCloudFailure(raw)
  assert.ok(text.includes('-504002'))
  assert.ok(text.includes('未登录'), `提示丢失根因：${text}`)
})

test('超时与网络失败各自给出可操作指引', () => {
  const timeout = describeCloudFailure('errCode: -504002 functions execute fail | errMsg: request timeout')
  assert.ok(timeout.includes('超时'))
  assert.ok(timeout.includes('重试'))

  const network = describeCloudFailure('errMsg: request:fail invalid url')
  assert.ok(network.includes('网络'))
})

test('未知错误也不丢原始信息', () => {
  const text = describeCloudFailure('errCode: -504002 functions execute fail | errMsg: Error: 磁盘已满')
  assert.ok(text.includes('磁盘已满'), `提示丢失根因：${text}`)
})

test('无错误码时提示仍可读', () => {
  const text = describeCloudFailure('something went wrong')
  assert.ok(text.length > 0)
  assert.ok(text.includes('something went wrong'))
})

test('初始化失败被单独归类并给出可在开发者工具执行的提示', () => {
  // cloud.ts 在 init 抛错后用固定文案快速失败，raw 为 init 的原始错误
  const raw = '云开发初始化失败，云端功能不可用 | errMsg: invalid env'
  assert.equal(classifyCloudFailure(raw), 'init')
  const text = describeCloudFailure(raw)
  assert.ok(text.includes('云开发'), '未提示在开发者工具核对云环境')
  assert.ok(text.includes('本机数据'), '未说明期间使用本机数据')
  // 初始化失败不是单个函数的问题，不应误导用户去重新部署
  assert.ok(!text.includes('重新上传部署'), '初始化失败不应提示重新部署云函数')
})

test('初始化失败无原始原因时提示仍然完整', () => {
  // 无 errMsg 标记时根因片段回退为整段原文，提示中会原样带出该文案
  const text = describeCloudFailure('云开发初始化失败，云端功能不可用')
  assert.ok(text.includes('云开发初始化失败'))
  assert.ok(text.includes('云端功能不可用'), '缺少初始化失败的原始说明')
})

test('云服务在初始化失败时快速失败，不再发起云端请求', () => {
  const source = read('src/services/cloud.ts')
  // init 必须被捕获：未捕获时控制台只剩无上下文的 cloud init error
  assert.match(source, /try\s*\{\s*Taro\.cloud\.init\(/, 'cloud.init 未包在 try 中')
  assert.match(source, /catch\s*\(initError\)/, 'cloud.init 缺少错误捕获')
  assert.ok(source.includes('env: CLOUD_ENV_ID'), '初始化失败日志未带环境 ID')
  // callCloud 需在调用前拦截，避免发起注定失败的请求并触发底层重试
  const callIndex = source.indexOf('export async function callCloud')
  const guardIndex = source.indexOf('if (cloudInitError)', callIndex)
  const requestIndex = source.indexOf('Taro.cloud.callFunction({', callIndex)
  assert.ok(callIndex > 0 && guardIndex > callIndex, 'callCloud 未拦截初始化失败状态')
  assert.ok(requestIndex > guardIndex, '初始化失败拦截必须早于云函数调用')
})

test('原始微信错误经同步服务后不再只剩无信息量的壳', () => {
  // 端到端复现：修复前 lastError 为 80 字符截断，只剩 errMsg: 前缀。
  const raw =
    "cloud.callFunction:fail Error: errCode: -504002 functions execute fail | errMsg: Error: Cannot find module 'wx-server-sdk' at Function.Module._resolveFilename (module.js:538:15)"
  const before = raw.slice(0, 80)
  assert.ok(
    !before.includes('Cannot find module'),
    '前置断言失效：截断后本应已丢失根因'
  )
  const after = describeCloudFailure(raw).slice(0, 120)
  assert.ok(after.includes('Cannot find module'), `修复后仍丢失根因：${after}`)
  assert.ok(after.includes('wx-server-sdk'))
})

test('同步服务对失败文案做可读化处理', () => {
  const source = read('src/services/sync.ts')
  assert.ok(source.includes('describeCloudFailure'), '同步服务未使用可读化文案')
  assert.ok(!source.includes('message.slice(0, 80)'), '仍在用会截断根因的 80 字符上限')
  assert.ok(!source.includes('message.slice(0, 40)'), 'Toast 文案仍在截断根因')
})
