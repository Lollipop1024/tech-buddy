import { create } from 'zustand'
import Taro from '@tarojs/taro'
import { MINE_DATA } from '@/mock/design-data'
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
  nickname: MINE_DATA.name,
  gender: 'unknown',
  birthday: '',
  signature: ''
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
}

export const useUserStore = create<UserState>((set, get) => ({
  openid: null,
  profile: DEFAULT_PROFILE,
  setOpenid: (id) => set({ openid: id }),
  setAvatar: (url) => get().updateProfile({ avatar: url }),
  updateProfile: (patch) => {
    // 合并后再持久化，保证本地存储始终是完整资料
    const next: UserProfile = { ...get().profile, ...patch }
    try {
      Taro.setStorageSync(STORAGE_KEY, next)
    } catch (e) {
      console.warn('[user] persist profile failed', e)
    }
    set({ profile: next })
  },
  hydrateProfile: () => {
    try {
      const saved = Taro.getStorageSync(STORAGE_KEY) as UserProfile | ''
      // 仅当存储为合法对象时合并，避免脏数据覆盖默认
      if (saved && typeof saved === 'object') {
        set({ profile: { ...DEFAULT_PROFILE, ...saved } })
      }
    } catch (e) {
      console.warn('[user] hydrate profile failed', e)
    }
  }
}))

/** 便于页面/组件在订阅外直接读取当前资料（如弹窗初始值） */
export type { Gender }
