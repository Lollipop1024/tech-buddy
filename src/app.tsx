import type { PropsWithChildren } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ThemeRoot from './components/ThemeRoot'
import ErrorBoundary from './components/ErrorBoundary'
import './app.scss'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 5 * 60 * 1000 }
  }
})

/**
 * H5 端根字号同步（小程序端 rpx 由微信运行时按屏宽换算，无需处理）。
 * Taro H5 把 rpx 按固定比例（40rpx = 1rem）编译为 rem，但运行时不设置 html 字号，
 * 默认 16px 会让画布整体缩小且不随视口变化。这里令 750rpx 恒等于视口宽度，
 * 与小程序端保持一致；桌面端仍由 app.scss 的 53.3px !important 约束为 400px 手机宽度。
 */
if (process.env.TARO_ENV === 'h5' && typeof document !== 'undefined') {
  const syncRootFontSize = () => {
    document.documentElement.style.fontSize = `${(window.innerWidth / 750) * 40}px`
  }
  syncRootFontSize()
  window.addEventListener('resize', syncRootFontSize)
}

export default function App({ children }: PropsWithChildren) {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeRoot>{children}</ThemeRoot>
      </QueryClientProvider>
    </ErrorBoundary>
  )
}
