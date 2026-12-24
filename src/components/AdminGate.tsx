import { View, Text } from '@tarojs/components'
import { PropsWithChildren, useEffect } from 'react'
import { useAdmin } from '@/hooks/useAdmin'
import { useGlassClass } from '@/hooks/useGlassClass'
import { useThemeClass } from '@/hooks/useThemeClass'
import { useViewportClass } from '@/hooks/useViewportClass'
import { goHome } from '@/router'

// 管理页唯一权限闸门（§4.12.2）：全项目仅此处做重定向，
// admin 页面不再各自重复 loading / !isAdmin 分支。
// 主题 class 同样挂在此页面级根节点：小程序端 App 层状态更新不传播到页面，
// 必须让 admin 分包也由自身 state 驱动 .theme-x.mode 下的 CSS 变量重算。
export default function AdminGate({ children }: PropsWithChildren) {
  const { isAdmin, loading } = useAdmin()
  const themeClassName = useThemeClass()
  const glassClassName = useGlassClass()
  // 响应式 class 挂页面级根节点，让 admin 分包同样由 JS 实测宽度驱动断点。
  const viewportClassName = useViewportClass()

  // 副作用不放在 render 中，避免渲染期导航
  useEffect(() => {
    if (isAdmin === false) {
      // 非管理员回落到首页；原先指向未注册的 interview 页，会导致白屏
      goHome()
    }
  }, [isAdmin])

  // admin-root 提供主题文字色/背景色：否则未显式设色的文字会继承 page 的硬编码深色，
  // 在暗色管理页上与深色背景对比度不足（见 app.scss 的 .admin-root 说明）。
  if (loading) {
    return (
      <View className={`admin-root ${themeClassName} ${glassClassName} ${viewportClassName}`}>
        <Text>校验权限…</Text>
      </View>
    )
  }
  if (!isAdmin)
    return <View className={`admin-root ${themeClassName} ${glassClassName} ${viewportClassName}`} />
  return (
    <View className={`admin-root ${themeClassName} ${glassClassName} ${viewportClassName}`}>
      {children}
    </View>
  )
}
