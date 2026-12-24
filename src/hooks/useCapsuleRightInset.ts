import Taro from '@tarojs/taro'
import { useEffect, useState } from 'react'
import { DESKTOP_INNER_BASE_PADDING, resolveCapsuleRightPadding } from '@/utils/viewport'

/**
 * 读取当前窗口宽度与胶囊左缘，推导桌面导航右侧胶囊避让内边距（px）。
 * 胶囊矩形随旋转/窗口缩放变化，故每次读取都重新测量，不缓存。
 * API 不可用或胶囊坐标为 0 时返回默认内边距 24px（H5 无胶囊，亦走此分支）。
 */
function readCapsuleRightPadding(): number {
  try {
    const windowWidth =
      typeof Taro.getWindowInfo === 'function' ? Taro.getWindowInfo().windowWidth : 0
    const capsule =
      process.env.TARO_ENV !== 'h5' && typeof Taro.getMenuButtonBoundingClientRect === 'function'
        ? Taro.getMenuButtonBoundingClientRect()
        : null
    return resolveCapsuleRightPadding(windowWidth, capsule?.left ?? 0)
  } catch {
    return DESKTOP_INNER_BASE_PADDING
  }
}

/**
 * 桌面导航胶囊避让 Hook：随窗口尺寸变化（旋转、PC 拖拽）更新右侧内边距。
 *
 * 与 useViewportClass 同理，由页面级组件（AppShell）消费并以内联 style 作用于
 * `.desktopInner`，避免搜索框被微信右上角胶囊（三点菜单 + 关闭按钮）遮挡。
 * 仅在原生胶囊存在且可能重叠时增大右内边距，宽屏 PC 保持默认 24px 不影响桌面观感。
 *
 * @returns `.desktopInner` 应使用的右内边距（px）
 */
export function useCapsuleRightInset(): number {
  const [paddingRight, setPaddingRight] = useState<number>(readCapsuleRightPadding)

  useEffect(() => {
    const sync = (): void => {
      const next = readCapsuleRightPadding()
      setPaddingRight((prev) => (prev === next ? prev : next))
    }
    sync()
    Taro.onWindowResize(sync)
    return () => Taro.offWindowResize(sync)
  }, [])

  return paddingRight
}
