import { View } from '@tarojs/components'
import type { PropsWithChildren } from 'react'
import { themeClass } from '@/theme'
import { useGlassClass } from '@/hooks/useGlassClass'
import { useThemeStore } from '@/store/useThemeStore'

// 全树主题根容器：挂载 .theme-x.mode 类，CSS 变量经层叠作用于全部后代。
// 必须使用解析后的实际模式：跟随系统时设置值为 system，CSS 只认 light/dark。
// 毛玻璃 class 同样挂在这里供 H5 与层级回退使用；小程序端真正生效的是页面级 AppShell。
export default function ThemeRoot({ children }: PropsWithChildren) {
  const theme = useThemeStore((s) => s.theme)
  const resolvedMode = useThemeStore((s) => s.resolvedMode)
  const glassClassName = useGlassClass()
  return <View className={`app-shell ${themeClass(theme, resolvedMode)} ${glassClassName}`}>{children}</View>
}
