import { useCallback, useEffect, useState } from 'react'
import { useDidShow } from '@tarojs/taro'
import { checkAdmin } from '@/services/admin.api'

// 会话层守卫（§4.12.2）：只消费云端返回的布尔，不落 storage、不进全局 store；
// 每次页面 onShow 重新校验，切账号/后台返回不会残留管理员态。
export function useAdmin() {
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null)

  const check = useCallback(async () => {
    try {
      const res = await checkAdmin()
      setIsAdmin(res.isAdmin)
    } catch {
      setIsAdmin(false)
    }
  }, [])

  useEffect(() => {
    check()
  }, [check])

  useDidShow(() => {
    check()
  })

  return { isAdmin, loading: isAdmin === null, refresh: check }
}
