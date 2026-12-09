/**
 * 用户登录服务：封装微信授权登录与手机号验证码登录的云端契约。
 * 与 services/cloud.ts 的分工：这里处理平台登录 API（Taro.login）与错误文案归一化，
 * 真正的网络出口仍只有 callCloud 一处。
 */
import Taro from '@tarojs/taro'
import { callCloud } from './cloud'
import type { LoginResult, SendCodeResult } from '@/types/auth'

/**
 * 获取微信登录凭证 code。
 * Taro.login 是静默授权，不会弹请求用户资料的弹窗；code 只用于确认授权时序，
 * 账户身份仍由云函数 getWXContext().OPENID 决定，客户端无法伪造。
 * @returns 微信登录 code
 * @throws 授权失败或 code 为空时抛出 Error
 */
export async function getWechatLoginCode(): Promise<string> {
  const result = await Taro.login()
  if (!result.code) throw new Error('微信授权失败，请重试')
  return result.code
}

/**
 * 微信授权登录：用 code 在云端登记账户，并顺带保存端上采集的微信昵称与同步资格。
 * 昵称仅作展示资料；云端另有校验与截断，不会因超长或脏数据阻断登录。
 * @param code - Taro.login 返回的登录凭证
 * @param nickname - 来自 input type="nickname" 的昵称；空串表示保留云端已有昵称
 * @param nicknameConsent - 是否同意提供昵称并开启同步；false 表示用户主动跳过，仅本机使用
 */
export function loginWithWechat(
  code: string,
  nickname = '',
  nicknameConsent = true
): Promise<LoginResult> {
  return callCloud<LoginResult>('login', { code, nickname, nicknameConsent })
}

/**
 * 下发手机号验证码；开发态返回 devCode 供本机联调。
 * @param phone - 大陆 11 位手机号
 */
export function sendPhoneCode(phone: string): Promise<SendCodeResult> {
  return callCloud<SendCodeResult>('sendPhoneCode', { phone })
}

/**
 * 验证码登录：校验通过后把手机号绑定当前微信身份。
 * @param phone - 大陆 11 位手机号
 * @param code - 6 位短信验证码
 */
export function loginWithPhone(phone: string, code: string): Promise<LoginResult> {
  return callCloud<LoginResult>('loginByPhone', { phone, code })
}

/**
 * 把异常转换为可直接展示的中文提示；云端已经给出中文 message 时原样透传。
 * 不暴露堆栈与内部错误码，网络类失败统一收敛为可理解的一句话。
 */
export function describeAuthError(error: unknown): string {
  if (error instanceof Error && error.message) {
    const message = error.message.trim()
    if (/network|timeout|ECONN|fetch failed|request:fail/i.test(message)) {
      return '网络异常，请检查网络后重试'
    }
    // 云数据库底层错误（-502001 / FailedOp 等）对用户不可读，统一收敛为可重试提示
    if (/-502001|-502005|database request fail|FailedOp|DuplicateWrite/i.test(message)) {
      return '登录服务暂不可用，请稍后重试'
    }
    return message.slice(0, 60)
  }
  return '网络异常，请稍后重试'
}
