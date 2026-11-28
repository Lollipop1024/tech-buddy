import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Text, View } from '@tarojs/components'

/** 错误边界内部状态：捕获到的异常与来源信息 */
interface BoundaryState {
  /** 是否存在未恢复的错误；为 true 时渲染兜底 UI 而非 children */
  hasError: boolean
  /** 错误对象（含 message / stack），兜底 UI 中展示以便定位 */
  error: Error | null
}

/**
 * 全局错误边界（AGENTS.md §7.7 要求）。
 *
 * 为什么需要：小程序端任意页面/组件在渲染期抛出异常时，React 会卸载整棵子树，
 * 表现为「整页白屏」且开发者工具控制台往往不直观。用错误边界兜底后，
 * 异常被捕获并渲染可读的错误信息，便于快速定位根因（如运行期 API 不支持、数据为空）。
 *
 * 边界只捕获「渲染期」与「生命周期」中的同步异常；事件回调（onClick 等）中的异常
 * 不会被捕获，需由调用方自行 try/catch（见 services 层约定）。
 */
export default class ErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  /** 初始无异常；state 必须在 constructor 外以静态初始值声明 */
  state: BoundaryState = { hasError: false, error: null }

  /**
   * 渲染期异常回调：写入 state 触发兜底 UI。
   * @param error - 捕获到的异常对象
   * @returns 触发重新渲染的新状态
   */
  static getDerivedStateFromError(error: Error): BoundaryState {
    return { hasError: true, error }
  }

  /**
   * 错误上报钩子：打印到控制台（含组件栈），便于在开发者工具追溯。
   * @param error - 异常对象
   * @param info - 组件堆栈信息
   */
  componentDidCatch(error: Error, info: ErrorInfo): void {
    // §8 日志规范：阻断性错误用 error 级；不在生产暴露原始堆栈给用户之外再打一份
    // eslint-disable-next-line no-console
    console.error('[ErrorBoundary] 渲染异常：', error, info.componentStack)
  }

  /**
   * 渲染：无异常时透传 children；有异常时降级为可读错误卡片。
   * @returns 正常子树或兜底 UI
   */
  render(): ReactNode {
    if (!this.state.hasError) return this.props.children
    const message = this.state.error?.message ?? '未知错误'
    return (
      <View
        style={{
          padding: '32rpx',
          minHeight: '100vh',
          boxSizing: 'border-box',
          background: '#fff',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center'
        }}
      >
        <Text style={{ fontSize: '34rpx', fontWeight: '700', color: '#ef4444' }}>页面渲染出错</Text>
        <Text style={{ fontSize: '26rpx', color: '#6b7280', marginTop: '16rpx', lineHeight: '40rpx' }}>
          {message}
        </Text>
        <Text style={{ fontSize: '22rpx', color: '#9ca3af', marginTop: '24rpx', lineHeight: '34rpx' }}>
          请将上方错误信息与开发者工具 Console 中的 [ErrorBoundary] 日志提供出来，以便定位修复。
        </Text>
      </View>
    )
  }
}
