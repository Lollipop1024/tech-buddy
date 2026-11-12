import { useEffect, useState } from 'react'
import Taro from '@tarojs/taro'

// 监听网络状态，用于断网/离线边界态（ui-design-spec.md §4.1）。
export function useNetwork() {
  const [online, setOnline] = useState(true)

  useEffect(() => {
    Taro.getNetworkType()
      .then((r) => setOnline(r.networkType !== 'none'))
      .catch(() => setOnline(true))

    const handler = (r: { isConnected?: boolean; networkType?: string }) => {
      setOnline(!!r.isConnected && r.networkType !== 'none')
    }
    Taro.onNetworkStatusChange(handler)
    return () => {
      try {
        Taro.offNetworkStatusChange(handler)
      } catch {
        /* 忽略 */
      }
    }
  }, [])

  return online
}
