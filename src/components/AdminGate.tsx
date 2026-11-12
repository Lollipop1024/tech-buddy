import { View, Text } from '@tarojs/components'
import { PropsWithChildren, useEffect } from 'react'
import { useAdmin } from '@/hooks/useAdmin'
import { goHome } from '@/router'

// 管理页唯一权限闸门（§4.12.2）：全项目仅此处做重定向，
// admin 页面不再各自重复 loading / !isAdmin 分支。
export default function AdminGate({ children }: PropsWithChildren) {
  const { isAdmin, loading } = useAdmin()

  // 副作用不放在 render 中，避免渲染期导航
  useEffect(() => {
    if (isAdmin === false) {
      // 非管理员回落到首页；原先指向未注册的 interview 页，会导致白屏
      goHome()
    }
  }, [isAdmin])

  if (loading) {
    return (
      <View>
        <Text>校验权限…</Text>
      </View>
    )
  }
  if (!isAdmin) return <View />
  return <>{children}</>
}
