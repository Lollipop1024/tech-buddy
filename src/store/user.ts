import { create } from 'zustand'
import Taro from '@tarojs/taro'
import type { Gender, UserProfile } from '@/types/profile'

/**
 * 用户全局状态（编辑资料功能的单一数据源）。
 * 说明：本小程序后端仅 admin 云函数为管理员专用，普通用户资料不落远端，
 * 故资料采用「本地存储持久化」策略（同设备生效），避免引入越权写接口。
 */
/** 本地持久化键 */
const STORAGE_KEY = 'user:profile'

/** 默认资料：昵称取画布默认值，其余留空，等待用户编辑 */
const DEFAULT_PROFILE: UserProfile = {
  avatar: null,
  nickname: '面试备考者',
  gender: 'unknown',
  birthday: '',
  signature: ''
}

/** 账户镜像字段：登录成功后由 auth store 写入 user:profile，退出登录时按字段撤回 */
const ACCOUNT_MIRRORED_FIELDS = ['nickname', 'avatar'] as const

/** 持久化结构：资料本体 + 账户镜像来源标记 */
interface StoredProfile extends UserProfile {
  /** 昵称是否来自账户镜像（微信登录写入）；退出登录时按此判定是否回退默认值 */
  nicknameFromAccount?: boolean
  /** 头像是否来自账户镜像；同上 */
  avatarFromAccount?: boolean
}

/**
 * 写入账户镜像：记录来源标记，使退出登录能精确区分「登录带入的昵称/头像」与
 * 「用户手动编辑的资料」——只撤镜像，不抹掉用户自己的编辑。
 * @param profile - 当前资料
 * @param patch - 账户带来的字段（昵称/头像）
 * @returns 带来源标记的新资料
 */
function applyAccountMirror(
  profile: UserProfile & StoredProfile,
  patch: Partial<Pick<UserProfile, 'nickname' | 'avatar'>>
): UserProfile & StoredProfile {
  const next = { ...profile, ...patch }
  if ('nickname' in patch) next.nicknameFromAccount = Boolean(patch.nickname)
  if ('avatar' in patch) next.avatarFromAccount = Boolean(patch.avatar)
  return next
}

/**
 * 撤回账户镜像：只回退「登录时带入且用户未手动改过」的昵称/头像到默认值。
 * 用户手动编辑过的字段（无镜像标记）原样保留，避免退出登录抹掉个人资料。
 * @param profile - 当前资料
 * @returns 撤回镜像后的资料
 */
function revokeAccountMirror(profile: UserProfile & StoredProfile): UserProfile & StoredProfile {
  const next = { ...profile }
  for (const field of ACCOUNT_MIRRORED_FIELDS) {
    if (!next[`${field}FromAccount`]) continue
    if (field === 'nickname') next.nickname = DEFAULT_PROFILE.nickname
    if (field === 'avatar') next.avatar = DEFAULT_PROFILE.avatar
    delete next[`${field}FromAccount`]
  }
  return next
}

interface UserState {
  /** 微信登录后的 openid；未登录为 null */
  openid: string | null
  /** 当前用户资料（编辑资料的数据源与保存目标） */
  profile: UserProfile
  setOpenid: (id: string | null) => void
  /** 头部快捷选择微信头像：直接更新 profile.avatar */
  setAvatar: (url: string | null) => void
  /** 合并更新资料字段，并写入本地存储 */
  updateProfile: (patch: Partial<UserProfile>) => void
  /** 启动时从本地存储恢复资料；无记录则保持默认 */
  hydrateProfile: () => void
  /**
   * 写入账户镜像（登录成功后由 auth store 调用）：昵称/头像入资料并记录来源，
   * 供退出登录时精确撤回，避免微信昵称在退出后残留。
   */
  applyAccountProfile: (patch: Partial<Pick<UserProfile, 'nickname' | 'avatar'>>) => void
  /** 退出登录时撤回账户镜像：镜像字段回退默认值，用户手动编辑的原样保留 */
  revokeAccountProfile: () => void
}

export const useUserStore = create<UserState>((set, get) => ({
  openid: null,
  profile: DEFAULT_PROFILE,
  setOpenid: (id) => set({ openid: id }),
  setAvatar: (url) => get().updateProfile({ avatar: url }),
  updateProfile: (patch) => {
    // 合并后再持久化，保证本地存储始终是完整资料
    const next: UserProfile & StoredProfile = { ...get().profile, ...patch }
    // 用户手动编辑昵称/头像时清除镜像标记：此后退出登录不再回退该字段。
    // 为什么在写入侧清标记：若只在撤回时判断，用户改过昵称后标记仍在，退出会把
    // 用户自己设置的昵称也抹成默认值，属于数据丢失。
    if ('nickname' in patch) delete next.nicknameFromAccount
    if ('avatar' in patch) delete next.avatarFromAccount
    try {
      Taro.setStorageSync(STORAGE_KEY, next)
    } catch (e) {
      console.warn('[user] persist profile failed', e)
    }
    set({ profile: next })
  },
  hydrateProfile: () => {
    try {
      const saved = Taro.getStorageSync(STORAGE_KEY) as (UserProfile & StoredProfile) | ''
      // 仅当存储为合法对象时合并，避免脏数据覆盖默认
      if (saved && typeof saved === 'object') {
        set({ profile: { ...DEFAULT_PROFILE, ...saved } })
      }
    } catch (e) {
      console.warn('[user] hydrate profile failed', e)
    }
  },
  applyAccountProfile: (patch) => {
    const next = applyAccountMirror(get().profile as UserProfile & StoredProfile, patch)
    try {
      Taro.setStorageSync(STORAGE_KEY, next)
    } catch (e) {
      console.warn('[user] persist account profile failed', e)
    }
    set({ profile: next })
  },
  revokeAccountProfile: () => {
    const current = get().profile as UserProfile & StoredProfile
    const hasMirror =
      current.nicknameFromAccount || current.avatarFromAccount
    if (!hasMirror) return
    const next = revokeAccountMirror(current)
    try {
      Taro.setStorageSync(STORAGE_KEY, next)
    } catch (e) {
      console.warn('[user] persist revoked profile failed', e)
    }
    set({ profile: next })
  }
}))

/** 便于页面/组件在订阅外直接读取当前资料（如弹窗初始值） */
export type { Gender }
