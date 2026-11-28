import { useThemeStore } from '@/store/useThemeStore'
import { themeClass } from '@/theme'

/**
 * 返回当前主题的根容器 class（`theme-<name> <mode>`）。
 *
 * 为什么需要它：微信小程序的 App 组件在页面中只渲染一次，App 层（ThemeRoot）的
 * zustand 状态更新不会传播到各页面节点，导致定义在 `.theme-x.mode` 上的 CSS 变量
 * 无法在页面内生效。把主题 class 下沉到「页面级组件」（AppShell / AdminGate），
 * 由页面自己的 state 驱动 className 更新，CSS 变量才会随主题切换重算。
 *
 * ThemeRoot 仍保留该 class 供 H5 与层级回退使用，两端不冲突（内层覆盖外层同名变量）。
 * @returns 形如 'theme-cartoon light' 的 class 字符串
 */
export function useThemeClass(): string {
  const theme = useThemeStore((state) => state.theme)
  // 用解析后的实际模式挂 class：跟随系统时 mode 可能是 system，CSS 只认 light/dark
  const mode = useThemeStore((state) => state.resolvedMode)
  return themeClass(theme, mode)
}
