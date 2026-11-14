import { useRef, type PointerEvent as ReactPointerEvent } from 'react'

interface SplitterProps {
  /** vertical = 拖拽改变宽度（左右分隔）；horizontal = 拖拽改变高度（上下分隔） */
  orientation: 'vertical' | 'horizontal'
  active: boolean
  onResizeStart: () => void
  onResize: (delta: number) => void
  onResizeEnd: () => void
}

/**
 * 可拖拽分隔条：监听指针事件，把相对上一帧的位移增量 delta 回报给父组件，
 * 由父组件按自身尺寸 + 最小/最大约束收敛，保证拖拽实时且不会越界。
 */
export function Splitter({ orientation, active, onResizeStart, onResize, onResizeEnd }: SplitterProps) {
  const startRef = useRef(0)

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const axis = orientation === 'vertical' ? e.clientX : e.clientY
    startRef.current = axis
    onResizeStart()
    const move = (ev: PointerEvent) => {
      const cur = orientation === 'vertical' ? ev.clientX : ev.clientY
      onResize(cur - startRef.current)
      startRef.current = cur
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      onResizeEnd()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <div
      className={`splitter splitter--${orientation}${active ? ' splitter--active' : ''}`}
      onPointerDown={onPointerDown}
      role="separator"
      aria-orientation={orientation === 'vertical' ? 'vertical' : 'horizontal'}
      aria-label={orientation === 'vertical' ? '调节侧边栏宽度' : '调节日志区高度'}
    />
  )
}
