import { View } from '@tarojs/components'
import type { PropsWithChildren } from 'react'
import { useThemeStore } from '../store/useThemeStore'

// 全树主题根容器：挂载 .theme-x.mode 类，CSS 变量经层叠作用于全部后代。
export default function ThemeRoot({ children }: PropsWithChildren) {
  const theme = useThemeStore((s) => s.theme)
  const mode = useThemeStore((s) => s.mode)
  return <View className={`app-shell theme-${theme} ${mode}`}>{children}</View>
}
