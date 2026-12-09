/**
 * 登录相关的纯逻辑（不依赖 Taro / 云端，便于单测）。
 * 涉及 storage 的读写放在 store/auth.ts，本模块只做校验与状态归一化。
 */
import type { AuthUser } from '../types/auth'

/** 登录态当前 schema 版本 */
export const AUTH_SCHEMA_VERSION = '1.0.0'

/** 登录态本地持久化键 */
export const AUTH_STORAGE_KEY = 'app:auth-state'

/** 短信验证码位数 */
export const PHONE_CODE_LENGTH = 6

/** 重发等待时间：与云端 sendPhoneCode 的 resendIn 保持一致 */
export const SMS_RESEND_MS = 60 * 1000

/** 持久化形态：包一层版本号，便于后续迁移 */
export interface PersistedAuth {
  schemaVersion: string
  user: AuthUser
}

const LOGIN_METHODS = ['wechat', 'phone']

/** 判断是否为普通对象，排除 null 与数组 */
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * 校验大陆手机号格式。
 * @param value - 用户输入的 11 位数字串
 * @returns 格式合法返回 true；空串或非大陆号段返回 false
 */
export function isValidPhone(value: string): boolean {
  return /^1[3-9]\d{9}$/.test(value)
}

/**
 * 校验短信验证码：必须是 6 位纯数字。
 * @param value - 用户输入的验证码
 */
export function isValidPhoneCode(value: string): boolean {
  return new RegExp(`^\\d{${PHONE_CODE_LENGTH}}$`).test(value)
}

/**
 * 手机号脱敏展示：仅保留前三位与后四位。
 * @param phone - 完整手机号或云端已脱敏的号码；null 时返回空串
 */
export function maskPhone(phone: string | null): string {
  if (typeof phone !== 'string' || phone.length !== 11) return phone ?? ''
  return `${phone.slice(0, 3)}****${phone.slice(7)}`
}

/**
 * 运行时守卫：校验存储中的对象是否为合法 AuthUser。
 * 关键字段必须齐全，避免脏 storage 让「已登录」状态误判后续同步。
 */
export function isAuthUser(value: unknown): value is AuthUser {
  if (!isObject(value)) return false
  return (
    typeof value.openid === 'string' &&
    value.openid.length > 0 &&
    (value.phone === null || typeof value.phone === 'string') &&
    typeof value.phoneBound === 'boolean' &&
    Array.isArray(value.loginMethods) &&
    value.loginMethods.every((method) => LOGIN_METHODS.includes(method as string)) &&
    typeof value.nickname === 'string' &&
    typeof value.avatar === 'string' &&
    typeof value.nicknameConsent === 'boolean' &&
    typeof value.lastLoginAt === 'number'
  )
}

/**
 * 归一化本地登录态；坏数据回退未登录，不阻断小程序启动。
 * @param raw - Taro.getStorageSync 读到的原始值
 * @returns 合法的持久化登录态；非法时返回 null
 */
export function normalizePersistedAuth(raw: unknown): PersistedAuth | null {
  if (!isObject(raw) || !isAuthUser(raw.user)) return null
  return {
    schemaVersion: typeof raw.schemaVersion === 'string' ? raw.schemaVersion : AUTH_SCHEMA_VERSION,
    user: raw.user
  }
}

/**
 * 构造可持久化的登录态快照。
 * @param user - 云端返回的账户投影
 */
export function createPersistedAuth(user: AuthUser): PersistedAuth {
  return { schemaVersion: AUTH_SCHEMA_VERSION, user }
}

/** 微信在未设置昵称时返回的匿名占位，不能当用户真实昵称展示 */
const ANONYMOUS_NICKNAMES = ['微信用户', 'WeChat User']

/**
 * 归一化授权接口返回的微信昵称。
 * 微信近年的 getUserProfile 对未设置昵称的用户返回匿名占位，需按「未获取到」处理，
 * 让用户走手动输入入口，而不是把「微信用户」当成真实昵称写死。
 * @param raw - Taro.getUserProfile 返回的 nickName
 * @returns 真实昵称；匿名占位或非法输入返回空串
 */
export function normalizeAuthorizedNickname(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const nickname = raw.trim()
  return nickname && !ANONYMOUS_NICKNAMES.includes(nickname) ? nickname : ''
}
