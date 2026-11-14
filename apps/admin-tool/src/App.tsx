import React, { useEffect, useRef, useState } from 'react'
import { useApp, type StepKey } from './state/store'
import { ParseStep } from './components/ParseStep'
import { QuestionBankStep } from './components/QuestionBankStep'
import { GenerateStep } from './components/GenerateStep'
import { ReviewStep } from './components/ReviewStep'
import { ExportStep } from './components/ExportStep'
import { SettingsStep } from './components/SettingsStep'
import { ErrorBoundary } from './components/ErrorBoundary'
import { LogPanel, Button } from './components/ui'
import { Splitter } from './components/Splitter'

const STEPS: { key: StepKey; label: string; title: string }[] = [
  { key: 'parse', label: '① 解析', title: '解析真题' },
  { key: 'bank', label: '② 题库管理', title: '题库管理' },
  { key: 'generate', label: '③ 生成', title: '生成练习题' },
  { key: 'review', label: '④ 审核', title: 'LLM 审核' },
  { key: 'export', label: '⑤ 导出', title: '校验与导出' },
  { key: 'settings', label: '⚙ 配置', title: 'LLM 配置' }
]

export default function App() {
  const { step, setStep, logs, running, reset, exportProgress, importProgress } = useApp()
  const fileRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  // —— 可拖拽分隔条：侧边栏宽度 / 日志区高度（会话内记忆，不落盘）——
  const SIDEBAR = { min: 180, max: 360, def: 236 }
  const LOG = { min: 96, max: 480, def: 176 }
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
  const [sidebarW, setSidebarW] = useState(SIDEBAR.def)
  const [logH, setLogH] = useState(LOG.def)
  const [dragging, setDragging] = useState<null | 'sidebar' | 'log'>(null)
  // 窄屏（≤900px）下外壳改为纵向堆叠，侧边栏宽度拖拽无意义，故隐藏该分隔条
  const [isNarrow, setIsNarrow] = useState(
    typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches
  )
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)')
    const handler = () => setIsNarrow(mq.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])
  const startDrag = (which: 'sidebar' | 'log') => {
    setDragging(which)
    document.body.style.userSelect = 'none'
    document.body.style.cursor = which === 'sidebar' ? 'col-resize' : 'row-resize'
  }
  const endDrag = () => {
    setDragging(null)
    document.body.style.userSelect = ''
    document.body.style.cursor = ''
  }
  const onSidebarResize = (d: number) => setSidebarW((w) => clamp(w + d, SIDEBAR.min, SIDEBAR.max))
  const onLogResize = (d: number) => setLogH((h) => clamp(h - d, LOG.min, LOG.max))

  // 内容区是复用的同一个滚动容器：从很长的生成页（推理面板）切到短页面时，
  // scrollTop / scrollLeft 会残留，导致新页面看起来错位、空白。切页时归零。
  useEffect(() => {
    const el = contentRef.current
    if (el) {
      el.scrollTop = 0
      el.scrollLeft = 0
    }
  }, [step])

  return (
    <ErrorBoundary resetKey={step}>
      <div className="app">
      <aside
        className="sidebar"
        style={isNarrow ? undefined : { width: sidebarW, flex: `0 0 ${sidebarW}px` }}
      >
        <div className="brand">
          <div className="brand__logo">TB</div>
          <div>
            <div className="brand__name">TechBuddy</div>
            <div className="brand__sub">题库管理台</div>
          </div>
        </div>
        <nav className="nav">
          {STEPS.map((s, i) => (
            <button
              key={s.key}
              className={`nav__item${step === s.key ? ' nav__item--active' : ''}`}
              onClick={() => setStep(s.key)}
            >
              <span className="nav__idx">{i + 1}</span>
              <span>{s.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar__foot">
          <Button
            variant="ghost"
            onClick={() => {
              const snap = exportProgress()
              const docId = snap.parseResult?.bundle?.docId ?? 'unknown'
              const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' })
              const url = URL.createObjectURL(blob)
              const a = document.createElement('a')
              a.href = url
              a.download = `workspace-${docId}.json`
              a.click()
              URL.revokeObjectURL(url)
            }}
          >
            保存进度
          </Button>
          <Button variant="ghost" onClick={() => fileRef.current?.click()}>
            加载进度
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (!f) return
              const reader = new FileReader()
              reader.onload = () => {
                try {
                  importProgress(JSON.parse(String(reader.result)))
                } catch {
                  alert('进度文件解析失败：不是有效的 workspace JSON')
                }
              }
              reader.readAsText(f)
              e.target.value = ''
            }}
          />
          <Button variant="ghost" onClick={reset}>
            重置流水线
          </Button>
        </div>
      </aside>

      {!isNarrow && (
        <Splitter
          orientation="vertical"
          active={dragging === 'sidebar'}
          onResizeStart={() => startDrag('sidebar')}
          onResize={onSidebarResize}
          onResizeEnd={endDrag}
        />
      )}

      <main className="main">
        <header className="topbar">
          <h1 className="topbar__title">{STEPS.find((s) => s.key === step)?.title}</h1>
          {running && <span className="topbar__running">{running}</span>}
        </header>
        <div className="content" ref={contentRef}>
          {step === 'parse' && <ParseStep key="parse" />}
          {step === 'bank' && <QuestionBankStep key="bank" />}
          {step === 'generate' && <GenerateStep key="generate" />}
          {step === 'review' && <ReviewStep key="review" />}
          {step === 'export' && <ExportStep key="export" />}
          {step === 'settings' && <SettingsStep key="settings" />}
        </div>
        <Splitter
          orientation="horizontal"
          active={dragging === 'log'}
          onResizeStart={() => startDrag('log')}
          onResize={onLogResize}
          onResizeEnd={endDrag}
        />
        <LogPanel logs={logs} style={{ height: logH }} />
      </main>
      </div>
    </ErrorBoundary>
  )
}
