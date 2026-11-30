import type { PropsWithChildren } from 'react'
import ThemeRoot from './components/ThemeRoot'
import ErrorBoundary from './components/ErrorBoundary'
import { useSyncScheduler } from '@/hooks/useSyncScheduler'
import './app.scss'

/**
 * H5 端根字号同步（小程序端 rpx 由微信运行时按屏宽换算，无需处理）。
 * Taro H5 把 rpx 按固定比例（40rpx = 1rem）编译为 rem，但运行时不设置 html 字号，
 * 默认 16px 会让画布整体缩小且不随视口变化。这里令 750rpx 恒等于视口宽度；
 * 新页面改用 px/% 与断点布局，rpx 仅存在于遗留设计组件。
 */
if (process.env.TARO_ENV === 'h5' && typeof document !== 'undefined') {
  const syncRootFontSize = () => {
    document.documentElement.style.fontSize = `${(window.innerWidth / 750) * 40}px`
  }
  syncRootFontSize()
  window.addEventListener('resize', syncRootFontSize)
}

export default function App({ children }: PropsWithChildren) {
  // 同步调度：身份探测 + 前台轮询 + 回前台补触发；不渲染任何 UI
  useSyncScheduler()
  return (
    <ErrorBoundary>
      <ThemeRoot>{children}</ThemeRoot>
    </ErrorBoundary>
  )
}
