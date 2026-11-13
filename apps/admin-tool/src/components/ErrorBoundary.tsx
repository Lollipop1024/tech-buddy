// 全局错误边界：捕获渲染期异常，避免单个组件崩溃导致整页白屏。
// 此前「生成题目后页面空白」即因数组混入 undefined 在渲染期抛错、无边界保护而卸载整棵树。
// 改用边界捕获后，异常会以可读卡片呈现并提供重试，而不是空白。
import React from 'react'

interface BoundaryState {
  error: Error | null
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; resetKey?: string },
  BoundaryState
> {
  constructor(props: { children: React.ReactNode; resetKey?: string }) {
    super(props)
    this.state = { error: null }
  }

  // 渲染期抛错时进入错误态，记录当前错误以便展示
  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error }
  }

  // 错误态此前会粘滞：某页抛错后切到任何页面都仍显示错误卡片（用户看到「页面错乱」）。
  // resetKey（当前步骤）变化时自动恢复，无需手动点「重试」。
  componentDidUpdate(prevProps: { children: React.ReactNode; resetKey?: string }) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  // 仅控制台留痕，不向用户暴露原始堆栈
  componentDidCatch(error: Error) {
    console.error('[ErrorBoundary] 渲染异常：', error)
  }

  handleRetry = () => {
    this.setState({ error: null })
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="errorfallback">
        <h3 className="errorfallback__title">页面渲染出错</h3>
        <p className="muted">
          已捕获一次渲染异常，未导致整页白屏。切换左侧步骤或点击下方「重试」即可恢复，并把下方信息反馈给开发者。
        </p>
        <pre className="errorfallback__detail">{error.message}</pre>
        <button className="btn" onClick={this.handleRetry}>
          重试
        </button>
      </div>
    )
  }
}
