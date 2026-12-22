/**
 * 登录态全局状态与持久化（单一数据源）。
 *
 * 为什么独立成 store：资料（useUserStore）是本机可编辑内容，登录态是账户身份，
 * 二者生命周期不同（登出只清身份，不抹掉本机资料与用户态）。
 * 登录成功后把 openid 镜像到 useUserStore，使阅读记录的 ownerKey 从 local 切换为账户。
 */
import { create } from 'zustand'
import Taro from '@tarojs/taro'
import {
  describeAuthError,
  getWechatLoginCode,
  loginWithPhone,
  loginWithWechat,
  sendPhoneCode
} from '@/services/auth'
import type { AuthActionResult, AuthUser } from '@/types/auth'
import {
  AUTH_STORAGE_KEY,
  createPersistedAuth,
  isValidPhone,
  isValidPhoneCode,
  normalizePersistedAuth
} from '@/utils/auth'
import { useUserStore } from './user'

/** 登录状态：unknown 保留给未来异步探测，当前启动即同步归一化 */
type AuthStatus = 'unknown' | 'loggedOut' | 'loggedIn'

interface AuthState {
  status: AuthStatus
  user: AuthUser | null
  /** 从本地存储重新读取登录态（App.onShow 时调用，覆盖多实例场景） */
  hydrate: () => void
  /** 写入登录结果并持久化；供服务层返回后调用 */
  applyLogin: (user: AuthUser) => void
  /** 退出登录：只清身份，本机用户态与资料原样保留 */
  logout: () => void
  /**
   * 微信授权登录全流程。nickname 来自端上 type="nickname" 输入框；
   * nicknameConsent=false 表示用户主动跳过昵称授权，仅本机使用、不同步。
   */
  signInWithWechat: (nickname?: string, nicknameConsent?: boolean) => Promise<AuthActionResult>
  /** 发送短信验证码；成功时返回开发态验证码 */
  requestPhoneCode: (phone: string) => Promise<AuthActionResult>
  /** 手机号验证码登录全流程 */
  signInWithPhone: (phone: string, code: string) => Promise<AuthActionResult>
}

/** 同步读取本地登录态；坏数据回退未登录，避免阻断启动 */
function readStoredUser(): AuthUser | null {
  try {
    return normalizePersistedAuth(Taro.getStorageSync(AUTH_STORAGE_KEY) as unknown)?.user ?? null
  } catch {
    return null
  }
}

const failure = (message: string): AuthActionResult => ({ success: false, message, devCode: '' })
const success = (devCode = ''): AuthActionResult => ({ success: true, message: '登录成功', devCode })

export const useAuthStore = create<AuthState>((set) => {
  const initialUser = readStoredUser()

  /** 持久化登录态，并镜像 openid / 账户资料到资料 store */
  const applyUser = (user: AuthUser): void => {
    try {
      Taro.setStorageSync(AUTH_STORAGE_KEY, createPersistedAuth(user))
    } catch (error) {
      // 存储写失败不阻断本次登录：内存态仍可用，下次启动回退未登录
      console.warn('[auth] 登录态持久化失败', error)
    }
    const profileStore = useUserStore.getState()
    profileStore.setOpenid(user.openid)
    if (user.nickname || user.avatar) {
      // 走账户镜像通道：记录「昵称/头像来自登录」的来源标记，
      // 退出登录时据此精确撤回，避免微信昵称在退出后残留显示。
      profileStore.applyAccountProfile({
        ...(user.nickname ? { nickname: user.nickname } : {}),
        ...(user.avatar ? { avatar: user.avatar } : {})
      })
    }
    set({ status: 'loggedIn', user })
  }

  return {
    status: initialUser ? 'loggedIn' : 'loggedOut',
    user: initialUser,

    hydrate: () => {
      const user = readStoredUser()
      useUserStore.getState().setOpenid(user?.openid ?? null)
      set({ status: user ? 'loggedIn' : 'loggedOut', user })
    },

    applyLogin: (user) => applyUser(user),

    logout: () => {
      try {
        Taro.removeStorageSync(AUTH_STORAGE_KEY)
      } catch (error) {
        console.warn('[auth] 清除登录态失败', error)
      }
      const profileStore = useUserStore.getState()
      // 退出后 ownerKey 回到 local；app:knowledge-state 与 app:sync-meta 不动。
      // 昵称/头像撤回账户镜像：登录带入的回退默认值，用户手动编辑的原样保留，
      // 避免「我的」页在退出后仍显示微信昵称与头像（残留用户信息）。
      profileStore.revokeAccountProfile()
      profileStore.setOpenid(null)
      set({ status: 'loggedOut', user: null })
    },

    signInWithWechat: async (nickname = '', nicknameConsent = true) => {
      try {
        const code = await getWechatLoginCode()
        const user = await loginWithWechat(code, nickname.trim(), nicknameConsent)
        applyUser(user)
        return success()
      } catch (error) {
        return failure(describeAuthError(error))
      }
    },

    requestPhoneCode: async (phone) => {
      if (!isValidPhone(phone)) return failure('请输入正确的 11 位手机号')
      try {
        const result = await sendPhoneCode(phone)
        return {
          success: true,
          message: '验证码已发送',
          devCode: result.devCode || ''
        }
      } catch (error) {
        return failure(describeAuthError(error))
      }
    },

    signInWithPhone: async (phone, code) => {
      if (!isValidPhone(phone)) return failure('请输入正确的 11 位手机号')
      if (!isValidPhoneCode(code)) return failure('请输入 6 位数字验证码')
      try {
        const user = await loginWithPhone(phone, code)
        applyUser(user)
        return success()
      } catch (error) {
        return failure(describeAuthError(error))
      }
    }
  }
})
