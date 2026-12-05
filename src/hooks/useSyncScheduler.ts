/**
 * 同步调度 Hook：装配到 App 层，负责登录态恢复、前台轮询与回前台补触发。
 *
 * 为什么放 App 层：小程序后台无法可靠执行定时器，自动同步的真实语义是
 * 「到期后在使用小程序时同步」。前台每分钟轮询 + onShow 立即检查即可覆盖，
 * 不需要后台常驻能力。
 */
import { useEffect } from 'react'
import { useDidShow } from '@tarojs/taro'
import { useAuthStore } from '@/store/auth'
import { useUserStore } from '@/store/user'
import { useSyncStore } from '@/store/sync'

/** 前台轮询间隔：1 分钟（分钟级足够，避免频繁检查开销） */
const POLL_INTERVAL_MS = 60 * 1000

/**
 * 同步调度器：无返回值，仅挂载副作用。
 * 1. 启动时同步恢复登录态与本机资料（store 创建时已同步读一次，这里覆盖多实例场景）；
 * 2. 前台每 POLL_INTERVAL_MS 检查一次自动同步是否到期（未登录时 checkAutoSync 直接返回）；
 * 3. 每次页面 onShow 立即刷新元数据并检查到期（覆盖后台挂起后回来补触发）。
 *
 * 登录态是同步的硬前提：云函数 saveUserState 要求 users 集合存在当前 openid，
 * 未登录时所有触发点都不发云端请求，数据仅留本机暂存区。
 */
export function useSyncScheduler(): void {
  const hydrateAuth = useAuthStore((state) => state.hydrate)
  const hydrateProfile = useUserStore((state) => state.hydrateProfile)
  const checkAutoSync = useSyncStore((state) => state.checkAutoSync)
  const refresh = useSyncStore((state) => state.refresh)

  useEffect(() => {
    // 资料此前从未在启动时恢复，导致「我的」页编辑过的资料冷启动后丢失；一并修好
    hydrateProfile()
    hydrateAuth()
  }, [hydrateProfile, hydrateAuth])

  useEffect(() => {
    const timer = setInterval(() => {
      void checkAutoSync()
    }, POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [checkAutoSync])

  useDidShow(() => {
    hydrateAuth()
    refresh()
    void checkAutoSync()
  })
}
