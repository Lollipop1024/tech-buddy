import Taro from '@tarojs/taro'
import { CLOUD_ENV_ID } from '@/config/cloud'

// 初始化云开发：必须在任意 callFunction 之前完成，模块级执行一次即可。
// traceUser 便于在云开发控制台按用户追踪调用（仅调试有用，不影响逻辑）。
// Taro.cloud 在 WeChat 运行时不缺失；加一层存在性判断避免非微信构建（如纯 h5 测试）报错。
if (Taro.cloud) {
  Taro.cloud.init({ env: CLOUD_ENV_ID, traceUser: true })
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
