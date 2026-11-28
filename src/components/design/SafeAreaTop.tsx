import Taro from '@tarojs/taro'
import { View } from '@tarojs/components'
import { useMemo } from 'react'

/**
 * 读取顶部安全区高度（px）。
 * 为什么以胶囊按钮底缘为基准：页面为 navigationStyle: 'custom'，内容从 y=0 起绘，
 * 系统状态栏（时间/电量）与右上角胶囊按钮均悬浮在页面之上；
 * 仅按 statusBarHeight 留白仍会与胶囊重叠（刘海屏机型差异更大），
 * 故取胶囊底缘作为安全线，兼容各机型的状态栏高度差异。
 * 降级链：胶囊矩形 → 状态栏高度 + 44px 等效导航栏 → 0。
 * @returns 顶部需要预留的高度（px），已含 8px 呼吸间距
 */
function readTopInset(): number {
  // 小程序端优先读胶囊矩形（H5 无此 API）
  if (process.env.TARO_ENV !== 'h5' && typeof Taro.getMenuButtonBoundingClientRect === 'function') {
    const rect = Taro.getMenuButtonBoundingClientRect()
    if (rect && rect.bottom > 0) return rect.bottom + 8
  }
  if (typeof Taro.getWindowInfo === 'function') {
    const statusBarHeight = Taro.getWindowInfo().statusBarHeight || 0
    if (statusBarHeight > 0) return statusBarHeight + 44
  }
  if (typeof Taro.getSystemInfoSync === 'function') {
    const statusBarHeight = Taro.getSystemInfoSync().statusBarHeight || 0
    if (statusBarHeight > 0) return statusBarHeight + 44
  }
  // H5 无系统状态栏，不需要占位
  return 0
}

/**
 * 顶部安全区占位：为固定头部预留「系统状态栏 + 胶囊按钮」的高度，
 * 避免系统 UI 遮挡头部内容（首页头像/招呼语、题库标题行等）。
 * 自身透明不着色，白色头部背景经 .header 自然延伸覆盖状态栏区域。
 * 由 AppShell 的移动端头部统一挂载，所有使用 AppShell 的页面自动获得安全区占位。
 * 使用前提：页面 config 必须声明 navigationStyle: 'custom'（隐藏系统导航栏）。
 * 默认导航栏页面（如管理台各子页）已由系统预留状态栏与胶囊区域，再叠加本组件会产生整块空白。
 * @returns 高度为安全区高度的空 View
 */
export default function SafeAreaTop() {
  // 窗口度量在一次会话内不变，挂载时计算一次即可
  const height = useMemo(readTopInset, [])
  return <View style={{ height: `${height}px` }} />
}
