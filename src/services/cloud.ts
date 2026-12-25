import Taro from '@tarojs/taro'
import { CLOUD_ENV_ID } from '@/config/cloud'

/**
 * 云开发初始化失败的原因；为空表示初始化成功或尚未执行。
 * 初始化失败后底层云端能力不可用，此时发起任何调用都必然失败。
 */
let cloudInitError = ''

// 初始化云开发：必须在任意 callFunction 之前完成，模块级执行一次即可。
// traceUser 便于在云开发控制台按用户追踪调用（仅调试有用，不影响逻辑）。
// Taro.cloud 在 WeChat 运行时不缺失；加一层存在性判断避免非微信构建（如纯 h5 测试）报错。
// 为什么捕获初始化异常：init 的报错栈全在微信基础库内部，不捕获时只会在控制台留下
// 一条无上下文的「cloud init error」，且后续每次 callFunction 都会重复发起注定失败的请求。
// 这里改为记录一条带环境 ID 的中文日志，并由 callCloud 统一快速失败。
if (Taro.cloud) {
  try {
    Taro.cloud.init({ env: CLOUD_ENV_ID, traceUser: true })
  } catch (initError) {
    cloudInitError = initError instanceof Error ? initError.message : String(initError)
    console.warn('[cloud] 云开发初始化失败，云端功能不可用，将回退本地数据', {
      env: CLOUD_ENV_ID,
      reason: cloudInitError
    })
  }
}

// 全项目唯一后端调用出口（§3.1 服务层）：所有能力统一经 admin 云函数按 action 分发，
// 不再混用自定义 HTTP 端点与云函数调用两套范式。
export const CLOUD_FUNCTION = 'admin'

export interface CloudResult<T = unknown> {
  success: boolean
  data?: T
  message?: string
  stage?: string
}

export class CloudError extends Error {
  /**
   * @param message - 面向调用方的错误文案
   * @param stage - 可选的阶段标识（保留供上层分类）
   * @param raw - 微信原始 errMsg；上层做根因提取时需要它，不要在这里丢掉
   */
  constructor(message: string, public stage?: string, public raw?: string) {
    super(message)
    this.name = 'CloudError'
  }
}

export async function callCloud<T = unknown>(
  action: string,
  data: object = {}
): Promise<T> {
  // 初始化已失败时不再发起请求：底层云端能力不可用，调用只会得到无信息量的 system error，
  // 还会触发微信内部多次重试。直接抛出带阶段标识的错误，交由调用方走各自的本地回退。
  if (cloudInitError) {
    throw new CloudError('云开发初始化失败，云端功能不可用', 'init', cloudInitError)
  }
  const res = await Taro.cloud.callFunction({
    name: CLOUD_FUNCTION,
    data: { action, ...data }
  })
  const result = res.result as CloudResult<T>
  if (!result.success) {
    throw new CloudError(result.message || 'cloud action rejected', result.stage)
  }
  return result.data as T
}
