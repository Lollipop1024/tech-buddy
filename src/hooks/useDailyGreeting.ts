/**
 * 每日问候 Hook：页面只关心当前展示文案，缓存与降级由服务层处理。
 * 小程序端 App 层状态更新不传播到页面节点，因此数据由页面级 Hook 自行加载。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useDidShow } from '@tarojs/taro'
import { getGreeting, greetingSlot } from '@/services/greeting'
import type { Greeting } from '@/services/greeting'

/** 首页问候语状态；切后台再回来时按「日期 + 时段」判断是否需要重新取 */
export function useDailyGreeting() {
  const [greeting, setGreeting] = useState<Greeting | null>(null)
  const loadedSlot = useRef('')

  const load = useCallback((force = false) => {
    const slot = greetingSlot()
    if (!force && loadedSlot.current === slot) return
    loadedSlot.current = slot
    getGreeting()
      .then(setGreeting)
      .catch((error: unknown) => {
        // 服务层已有本地回退；这里只兜住极端异常，避免页面白屏。
        console.warn('[greeting] 加载失败', error)
        setGreeting(null)
      })
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // 跨零点或跨时段（6/11/14/18 点）回到首页时刷新，同一时段返回不重复请求。
  useDidShow(() => {
    load()
  })

  return { greeting }
}
