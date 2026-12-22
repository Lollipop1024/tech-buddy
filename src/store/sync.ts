/**
 * 用户态同步的全局状态与触发调度（zustand，与 useThemeStore 同模式）。
 *
 * 触发优先级（同时只跑一个任务）：
 * 1. 手动「立即同步」——忽略间隔限制；
 * 2. 自动到期——enabled && dirty && 已过 nextSyncAt，由前台轮询与 App.onShow 检查；
 * 3. 失败重试——按 1/5/15 分钟退避，超过上限暂停。
 *
 * 为什么用模块级 inFlight 而非仅 store 的 status：小程序 App 层状态更新不传播到页面节点，
 * 互斥锁需要在模块作用域，避免页面实例各自持有副本导致并发触发两次同步。
 */
import { create } from 'zustand'
import {
  loadSyncMeta,
  markDirty,
  performSync,
  setSyncEnabled,
  setSyncInterval
} from '@/services/sync'
import type { SyncMeta, SyncResult } from '@/services/sync'
import { isAutoSyncDue } from '@/utils/sync-meta'
import { applyRemoteState, setSyncDirtyMarker } from '@/hooks/useKnowledge'
import { useAuthStore } from './auth'

/** 同步 store 暴露的状态与操作 */
interface SyncState {
  meta: SyncMeta
  /** 是否正在同步（模块级锁的镜像，供 UI 禁用按钮） */
  isSyncing: boolean
  setEnabled: (enabled: boolean) => void
  setInterval: (intervalMs: number) => void
  syncNow: () => Promise<SyncResult>
  checkAutoSync: () => Promise<void>
  refresh: () => void
}

/** 模块级同步锁：任一时刻只允许一个同步任务 */
let inFlight = false

/** 注入 dirty 标记：用户写操作经 hooks 触发时同步标记 app:sync-meta */
setSyncDirtyMarker(() => {
  const meta = loadSyncMeta()
  markDirty(meta)
})

export const useSyncStore = create<SyncState>((set, get) => ({
  meta: loadSyncMeta(),
  isSyncing: false,

  /** 刷新元数据（页面 onShow 时调用，读取其它实例可能写入的变化） */
  refresh: () => set({ meta: loadSyncMeta() }),

  setEnabled: (enabled) => {
    const meta = setSyncEnabled(loadSyncMeta(), enabled)
    set({ meta })
  },

  setInterval: (intervalMs) => {
    const meta = setSyncInterval(loadSyncMeta(), intervalMs)
    set({ meta })
  },

  /**
   * 立即同步（手动最高优先级）。进行中直接返回，避免重复触发。
   */
  syncNow: async () => {
    const blocked = (message: string): SyncResult => ({ success: false, message, detail: '', state: null })
    if (inFlight) return blocked('同步进行中')
    // 云函数以 users 集合中的账户记录放行写入；客户端提前拦截并给出可操作引导，
    // 本地数据与 dirty 保持不变，授权昵称后首次 syncNow 会完整上传。
    const authUser = useAuthStore.getState().user
    if (!authUser) return blocked('请先登录后再同步')
    // 微信登录时主动跳过昵称授权的用户仅本机使用；云端 user-state 同样拒绝其读写。
    if (!authUser.nicknameConsent) return blocked('请授权昵称后再同步')
    inFlight = true
    set({ isSyncing: true })
    try {
      const result = await performSync()
      // 用云端合并态刷新本机共享状态并广播，页面收藏/历史立即同步更新
      if (result.success && result.state) applyRemoteState(result.state)
      set({ meta: loadSyncMeta() })
      return result
    } finally {
      inFlight = false
      set({ isSyncing: false })
    }
  },

  /**
   * 自动同步检查：仅在到期且有 dirty 时触发；失败退避时间到也重试。
   * 由前台定时器与 App.onShow 调用，不阻塞调用方。
   */
  checkAutoSync: async () => {
    if (inFlight) return
    const meta = loadSyncMeta()
    set({ meta })
    const authUser = useAuthStore.getState().user
    if (!authUser || !authUser.nicknameConsent) return
    const due = isAutoSyncDue(meta)
    // 失败重试：由 performSync 写入的 nextSyncAt 承担（失败时已设为退避时间），此处同样按到期判断
    if (!due) return
    await get().syncNow()
  }
}))
