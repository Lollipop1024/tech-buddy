/**
 * 同步调度 Hook：装配到 App 层，负责身份探测、前台轮询与回前台补触发。
 *
 * 为什么放 App 层：小程序后台无法可靠执行定时器，自动同步的真实语义是
 * 「到期后在使用小程序时同步」。前台每分钟轮询 + onShow 立即检查即可覆盖，
 * 不需要后台常驻能力。
 */
import { useEffect } from 'react'
import { useDidShow } from '@tarojs/taro'
import { checkAdmin } from '@/services/admin.api'
import { useSyncStore } from '@/store/sync'

/** 前台轮询间隔：1 分钟（分钟级足够，避免频繁检查开销） */
const POLL_INTERVAL_MS = 60 * 1000

/**
 * 同步调度器：无返回值，仅挂载副作用。
 * 1. 启动时调 checkAdmin 拿 openid（公开 action，无需管理员权限），设置身份可用性；
 * 2. 前台每 POLL_INTERVAL_MS 检查一次自动同步是否到期；
 * 3. 每次页面 onShow 立即刷新元数据并检查到期（覆盖后台挂起后回来补触发）。
 */
export function useSyncScheduler(): void {
  const setHasIdentity = useSyncStore((state) => state.setHasIdentity)
  const checkAutoSync = useSyncStore((state) => state.checkAutoSync)
  const refresh = useSyncStore((state) => state.refresh)

  useEffect(() => {
    let active = true
    // checkAdmin 返回 openid，仅用于判断身份，不进入管理员态
    checkAdmin()
      .then((result) => {
        if (active) setHasIdentity(Boolean(result.openid))
      })
      .catch(() => {
        if (active) setHasIdentity(false)
      })
    return () => {
      active = false
    }
  }, [setHasIdentity])

  useEffect(() => {
    const timer = setInterval(() => {
      void checkAutoSync()
    }, POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [checkAutoSync])

  useDidShow(() => {
    refresh()
    void checkAutoSync()
  })
}
