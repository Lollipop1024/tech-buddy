import React, { useState } from 'react'

type Tone =
  | 'default'
  | 'source'
  | 'llm'
  | 'rule'
  | 'pass'
  | 'warn'
  | 'fail'
  | 'info'

export function Card({
  title,
  desc,
  children,
  actions
}: {
  title?: React.ReactNode
  desc?: React.ReactNode
  children: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <section className="card">
      {(title || actions) && (
        <header className="card__head">
          <div>
            {title && <h3 className="card__title">{title}</h3>}
            {desc && <p className="card__desc">{desc}</p>}
          </div>
          {actions && <div className="card__actions">{actions}</div>}
        </header>
      )}
      <div className="card__body">{children}</div>
    </section>
  )
}

export function Button({
  children,
  onClick,
  variant = 'primary',
  disabled,
  type = 'button'
}: {
  children: React.ReactNode
  onClick?: () => void
  variant?: 'primary' | 'ghost' | 'danger'
  disabled?: boolean
  type?: 'button' | 'submit'
}) {
  return (
    <button type={type} className={`btn btn--${variant}`} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  )
}

export function Tag({ children, tone = 'default' }: { children: React.ReactNode; tone?: Tone }) {
  return <span className={`tag tag--${tone}`}>{children}</span>
}

export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="stat">
      <div className="stat__value">{value}</div>
      <div className="stat__label">{label}</div>
      {hint && <div className="stat__hint">{hint}</div>}
    </div>
  )
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      {children}
      {hint && <span className="field__hint">{hint}</span>}
    </label>
  )
}

export function Spinner() {
  return <span className="spinner" />
}

// 进度条有两种形态：
//  - 确定性（done/total）：生成 / 审核等异步步骤的实时百分比进度
//  - 不确定（indeterminate）：解析 / 校验等同步或快速步骤，用动画条纹表示「处理中」
export function ProgressBar({
  done = 0,
  total = 0,
  indeterminate = false
}: {
  done?: number
  total?: number
  indeterminate?: boolean
}) {
  if (indeterminate) {
    return (
      <div className="progress">
        <div className="progress__track">
          <div className="progress__bar progress__bar--indeterminate" />
        </div>
        <span className="progress__text">处理中…</span>
      </div>
    )
  }
  const p = total ? Math.round((done / total) * 100) : 0
  return (
    <div className="progress">
      <div className="progress__track">
        <div className="progress__bar" style={{ width: `${p}%` }} />
      </div>
      <span className="progress__text">
        {done}/{total}
      </span>
    </div>
  )
}

const VERDICT_LABEL: Record<string, string> = { pass: '通过', warn: '警示', fail: '不通过' }

export function VerdictBadge({ verdict }: { verdict: 'pass' | 'warn' | 'fail' }) {
  return <Tag tone={verdict}>{VERDICT_LABEL[verdict]}</Tag>
}

// 日志阶段中文标签与配色（阶段徽章）
const PHASE_LABEL: Record<string, string> = {
  parse: '解析',
  generate: '生成',
  review: '审核',
  export: '导出',
  system: '系统'
}
// 日志级别对应的左边框色，便于一眼区分严重程度
const LEVEL_COLOR: Record<string, string> = {
  info: '#3b82f6',
  debug: '#64748b',
  warn: '#f59e0b',
  error: '#ef4444'
}

export function LogPanel({ logs }: { logs: import('../state/store').LogEntry[] }) {
  return (
    <div className="logpanel">
      <div className="logpanel__title">运行日志</div>
      <div className="logpanel__body">
        {logs.length ? (
          logs.map((l) => (
            <div
              key={l.id}
              style={{
                borderLeft: `3px solid ${LEVEL_COLOR[l.level] ?? '#64748b'}`,
                padding: '4px 8px',
                marginBottom: 4,
                fontSize: 12,
                lineHeight: 1.5,
                background: '#0f172a'
              }}
            >
              <span className="logpanel__time">{l.time}</span>
              <span
                style={{
                  display: 'inline-block',
                  padding: '0 6px',
                  borderRadius: 4,
                  fontSize: 11,
                  color: '#0b1220',
                  background: LEVEL_COLOR[l.level] ?? '#64748b',
                  marginRight: 6
                }}
              >
                {PHASE_LABEL[l.phase] ?? l.phase}
              </span>
              <span>{l.message}</span>
              {l.detail && (
                <details style={{ marginTop: 2 }}>
                  <summary style={{ cursor: 'pointer', color: '#94a3b8' }}>详情</summary>
                  <pre
                    style={{
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      margin: '4px 0 0',
                      padding: 8,
                      borderRadius: 4,
                      background: '#1e293b',
                      color: '#e2e8f0'
                    }}
                  >
                    {l.detail}
                  </pre>
                </details>
              )}
            </div>
          ))
        ) : (
          <div className="logpanel__empty">暂无日志</div>
        )}
      </div>
    </div>
  )
}

export function Empty({ hint }: { hint: string }) {
  return <div className="empty">{hint}</div>
}

// 推理过程面板：统一生成（逐单元）/ 审核（整批）的 reasoning 展示，支持折叠与导出，
// 避免在 GenerateStep / ReviewStep 中重复内联样式。
export interface ReasoningEntry {
  id: string
  text: string
}

export function ReasoningPanel({
  title,
  desc,
  entries,
  tone = 'generate'
}: {
  title: string
  desc?: string
  entries: ReasoningEntry[]
  tone?: 'generate' | 'review'
}) {
  const [open, setOpen] = useState(true)
  const fullText = entries.map((e) => `【${e.id}】\n${e.text}`).join('\n\n')
  const download = () => {
    const blob = new Blob([fullText], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `reasoning-${tone}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }
  const copy = () => {
    void navigator.clipboard?.writeText(fullText)
  }
  return (
    <Card
      title={title}
      desc={desc}
      actions={
        <div className="row gap">
          <Button variant="ghost" onClick={copy}>
            复制
          </Button>
          <Button variant="ghost" onClick={download}>
            下载
          </Button>
          <Button variant="ghost" onClick={() => setOpen((o) => !o)}>
            {open ? '折叠' : '展开'}
          </Button>
        </div>
      }
    >
      {open && (
        <div className="reasoning">
          {entries.map((e) => (
            <div className="reasoning__item" key={e.id}>
              <div className="reasoning__id">{e.id}</div>
              <pre className="reasoning__text">{e.text || '（推理为空）'}</pre>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
