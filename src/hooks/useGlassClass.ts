import { useThemeStore } from '@/store/useThemeStore'

/**
 * 返回毛玻璃开关对应的根容器 class（`glass-on` / `glass-off`）。
 *
 * 为什么单独做成 Hook：与 useThemeClass 同理，微信小程序 App 层的 zustand 状态更新
 * 不会传播到页面节点。开关 class 必须和主题 class 一起下沉到页面级根节点
 * （AppShell / AdminGate），共享样式里的 `:global(.glass-on) &` 才能命中
 * 头部、TabBar 与弹窗遮罩这些后代节点；ThemeRoot 另挂一份供 H5 与层级回退使用。
 *
 * @returns 开关开启时为 'glass-on'，关闭时为 'glass-off'
 */
export function useGlassClass(): string {
  const enabled = useThemeStore((state) => state.glassEnabled)
  return enabled ? 'glass-on' : 'glass-off'
}
