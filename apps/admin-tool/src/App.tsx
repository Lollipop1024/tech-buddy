import React, { useEffect, useRef } from 'react'
import { useApp, type StepKey } from './state/store'
import { ParseStep } from './components/ParseStep'
import { GenerateStep } from './components/GenerateStep'
import { ReviewStep } from './components/ReviewStep'
import { ExportStep } from './components/ExportStep'
import { SettingsStep } from './components/SettingsStep'
import { ErrorBoundary } from './components/ErrorBoundary'
import { LogPanel, Button } from './components/ui'

const STEPS: { key: StepKey; label: string; title: string }[] = [
  { key: 'parse', label: '① 解析', title: '解析真题' },
  { key: 'generate', label: '② 生成', title: '生成练习题' },
  { key: 'review', label: '③ 审核', title: 'LLM 审核' },
  { key: 'export', label: '④ 导出', title: '校验与导出' },
  { key: 'settings', label: '⚙ 配置', title: 'LLM 配置' }
]

export default function App() {
  const { step, setStep, logs, running, reset, exportProgress, importProgress } = useApp()
  const fileRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)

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
      <aside className="sidebar">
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

      <main className="main">
        <header className="topbar">
          <h1 className="topbar__title">{STEPS.find((s) => s.key === step)?.title}</h1>
          {running && <span className="topbar__running">{running}</span>}
        </header>
        <div className="content" ref={contentRef}>
          {step === 'parse' && <ParseStep key="parse" />}
          {step === 'generate' && <GenerateStep key="generate" />}
          {step === 'review' && <ReviewStep key="review" />}
          {step === 'export' && <ExportStep key="export" />}
          {step === 'settings' && <SettingsStep key="settings" />}
        </div>
        <LogPanel logs={logs} />
      </main>
      </div>
    </ErrorBoundary>
  )
}
