import Taro from '@tarojs/taro'
import { useEffect, useState } from 'react'
import { buildViewportDiagnostics, resolveViewportClass } from '@/utils/viewport'
import type { ViewportDiagnosticsInput } from '@/utils/viewport'

export {
  MEDIUM_MIN_WIDTH,
  SPLIT_RATIO_THRESHOLD,
  WIDE_MIN_WIDTH,
  buildViewportDiagnostics,
  resolveViewportClass
} from '@/utils/viewport'

/**
 * 真机诊断开关：挂载与窗口宽度变化时打印一次设备/窗口/屏幕信息，
 * 便于确认平板分屏时小程序实际拿到的 windowWidth（定位断点未命中的根因）。
 * 仅含设备型号、平台与尺寸，不含用户隐私；拿到实测数据后可关闭。
 */
const ENABLE_VIEWPORT_DIAGNOSTICS = true

/**
 * 读取当前显示区域逻辑宽度。
 * 优先用 `getWindowInfo`（基础库 2.20+），低版本回退 `getSystemInfoSync`；
 * 读取失败返回 0，由调用方按保守的窄屏处理，避免误切桌面布局。
 */
function readWindowWidth(): number {
  try {
    const info =
      typeof Taro.getWindowInfo === 'function' ? Taro.getWindowInfo() : Taro.getSystemInfoSync()
    return typeof info.windowWidth === 'number' ? info.windowWidth : 0
  } catch {
    // 同步读取异常时返回 0，交给 resolveViewportClass 兜底为窄屏。
    return 0
  }
}

/**
 * 读取真机诊断所需的设备型号/平台与窗口/屏幕尺寸。
 * 设备信息用 `getDeviceInfo`（新 API），尺寸用 `getWindowInfo`；低版本统一回退
 * `getSystemInfoSync`。任一读取失败时字段置空/0，保证诊断本身不会阻断页面。
 */
function readViewportDiagnosticsInput(): ViewportDiagnosticsInput {
  try {
    const windowInfo =
      typeof Taro.getWindowInfo === 'function' ? Taro.getWindowInfo() : Taro.getSystemInfoSync()
    const deviceInfo =
      typeof Taro.getDeviceInfo === 'function' ? Taro.getDeviceInfo() : Taro.getSystemInfoSync()
    return {
      model: deviceInfo.model ?? '',
      platform: deviceInfo.platform ?? '',
      windowWidth: typeof windowInfo.windowWidth === 'number' ? windowInfo.windowWidth : 0,
      windowHeight: typeof windowInfo.windowHeight === 'number' ? windowInfo.windowHeight : 0,
      screenWidth: typeof windowInfo.screenWidth === 'number' ? windowInfo.screenWidth : 0,
      screenHeight: typeof windowInfo.screenHeight === 'number' ? windowInfo.screenHeight : 0
    }
  } catch {
    // 诊断读取失败不影响布局，返回全 0 兜底。
    return { model: '', platform: '', windowWidth: 0, windowHeight: 0, screenWidth: 0, screenHeight: 0 }
  }
}

/**
 * 打印一次真机视口诊断（仅在开关开启时）。
 * 用 console.info 使真机调试 vConsole 可见；输出 `[viewport]` 前缀便于检索过滤。
 */
function logViewportDiagnostics(): void {
  if (!ENABLE_VIEWPORT_DIAGNOSTICS) return
  // eslint-disable-next-line no-console
  console.info('[viewport]', buildViewportDiagnostics(readViewportDiagnosticsInput()))
}

/**
 * 页面级响应式 class Hook：随窗口尺寸变化（旋转、PC 拖拽窗口、平板分屏）实时更新。
 *
 * 与 useThemeClass / useGlassClass 同理，class 必须挂在页面级根节点
 * （AppShell / AdminGate）：小程序 App 层的状态更新不会传播到页面节点，
 * 只有页面自身 state 驱动根节点 class 重渲染，后代的 `:global(.vp-wide)`
 * 选择器才能命中并触发样式重算。用 JS 实测 `windowWidth` 而非 CSS 媒体查询，
 * 规避真机平板横屏 WebView 视口宽度与 windowWidth 不一致导致的断点失效。
 *
 * @returns 当前视口对应的累进 class（`vp-medium vp-wide` / `vp-medium` / `vp-narrow`）
 */
export function useViewportClass(): string {
  const [viewportClass, setViewportClass] = useState<string>(() =>
    resolveViewportClass(readWindowWidth())
  )

  useEffect(() => {
    // 记录上次诊断的宽度，避免同档位内每像素拖拽都刷屏（仅宽度实际变化时打印）。
    let lastDiagnosedWidth = Number.NaN
    const sync = (width: number): void => {
      const next = resolveViewportClass(width)
      // 同一档位内不触发重渲染，避免 PC 拖拽窗口时每像素变化都重算整棵树。
      setViewportClass((prev) => (prev === next ? prev : next))
      if (width !== lastDiagnosedWidth) {
        lastDiagnosedWidth = width
        logViewportDiagnostics()
      }
    }
    // 挂载后再同步一次：覆盖首帧与 effect 之间发生的旋转。
    sync(readWindowWidth())
    // 回调入参在各端类型/字段不统一，统一在回调内重新读取 windowWidth 更稳妥。
    const onResize = (): void => sync(readWindowWidth())
    Taro.onWindowResize(onResize)
    return () => Taro.offWindowResize(onResize)
  }, [])

  return viewportClass
}
