import React, { useState } from 'react'
import { useApp } from '../state/store'
import { Card, Button, Tag, Empty, VerdictBadge, ReasoningPanel, ProgressBar } from './ui'
import type { LLMError } from '../llm/client'

// 错误类型 → 展示色调（与生成步骤保持一致）
const KIND_TONE: Record<string, 'fail' | 'warn' | 'info'> = {
  network: 'fail',
  http: 'fail',
  parse: 'warn',
  config: 'warn',
  validate: 'warn',
  unknown: 'warn'
}

// 审核严重等级 → 中文标签 / 色调（S1 提示 / S2 可修复 / S3 阻断）
const SEV_LABEL: Record<string, string> = { S1: 'S1·提示', S2: 'S2·可修复', S3: 'S3·阻断' }
const SEV_TONE = { S1: 'info' as const, S2: 'warn' as const, S3: 'fail' as const }
const ISSUE_LABEL: Record<string, string> = {
  'direction-mismatch': '方向不符',
  'answer-key-mismatch': '答案key不符',
  'multi-missing-correct': '多选漏标',
  'extra-wrong-key': '多选多标',
  'dup-option': '选项重复',
  'same-meaning-option': '选项同义',
  'option-count': '选项数不符',
  'kind-mismatch': '题型不符',
  'stem-leak': '题干泄题',
  'distractor-offtopic': '干扰项偏离',
  'source-conflict': '与原文冲突',
  'no-correct-option': '无正确项',
  'content-safety': '内容安全',
  'missing-review': '漏判'
}

interface DetailGroup {
  kind: string
  count: number
  message: string
}

// 按错误类型分组汇总，避免 N 条重复刷屏（如整批 401 只汇总为「http：N 项」）
function summarize(details: LLMError[]): DetailGroup[] {
  const m = new Map<string, DetailGroup>()
  for (const d of details) {
    const g = m.get(d.kind)
    if (g) g.count += 1
    else m.set(d.kind, { kind: d.kind, count: 1, message: d.message })
  }
  return [...m.values()]
}

export function ReviewStep() {
  const { genResult, reviewResult, reviewReasoning, doReview, running, settings } = useApp()
  const [prog, setProg] = useState<{ d: number; t: number } | null>(null)

  if (!genResult) return <Empty hint="请先生成练习题（步骤②）。" />

  // 审核为整批 LLM 调用，通过 onProgress 实时驱动进度条
  const onReview = async () => {
    setProg(null)
    await doReview((d, t) => setProg({ d, t }))
    setProg(null)
  }

  const b = genResult.bundle
  const reviews = reviewResult?.reviews ?? []
  const reviewMap = new Map(reviews.map((r) => [r.id, r]))
  const details = reviewResult?.errorsDetail ?? []
  const sum = reviewResult?.summary ?? (() => {
    let pass = 0
    let warn = 0
    let ff = 0
    let fb = 0
    for (const r of reviews) {
      if (r.verdict === 'pass') pass++
      else if (r.verdict === 'warn') warn++
      else if (r.verdict === 'fail') {
        if (r.severity === 'S3') fb++
        else ff++
      }
    }
    return { pass, warn, failFixable: ff, failBlocking: fb, autoFixed: 0, rolledBack: 0 }
  })()
  const blockingIds =
    sum.failBlocking > 0
      ? reviews.filter((r) => r.verdict === 'fail' && r.severity === 'S3').map((r) => r.id)
      : []
  const gate = reviewResult?.gate ?? { canExport: blockingIds.length === 0, blockingIds }

  return (
    <div className="step">
      <Card
        title="③ LLM 审核练习题"
        desc="语义层质量闸门（题型合理 / 干扰项偏离 / 同义 / 泄题 / 内容安全），替代人工复审。未配置 LLM 时跳过，由程序自检兜底。"
        actions={<Button onClick={onReview} disabled={!!running}>{running || 'LLM 审核'}</Button>}
      >
        {prog && <ProgressBar done={prog.d} total={prog.t} />}
        {!reviewResult && (
          <div className="muted">
            点击「LLM 审核」对生成的练习题做质量审核。
            {settings.apiKey ? '' : '（当前未配置 API Key，将跳过审核，由程序自检兜底）'}
          </div>
        )}
        {reviewResult && (
          <div className="stats">
            <div className="stat stat--pass">
              <div className="stat__value">{sum.pass}</div>
              <div className="stat__label">通过</div>
            </div>
            <div className="stat stat--info">
              <div className="stat__value">{sum.warn}</div>
              <div className="stat__label">警示 S1</div>
            </div>
            <div className="stat stat--warn">
              <div className="stat__value">{sum.failFixable}</div>
              <div className="stat__label">可修复 S2</div>
            </div>
            <div className="stat stat--fail">
              <div className="stat__value">{sum.failBlocking}</div>
              <div className="stat__label">阻断 S3</div>
            </div>
            <div className="stat">
              <div className="stat__value">{reviewResult.usedLLM ? 'LLM' : '跳过'}</div>
              <div className="stat__label">审核模式</div>
            </div>
          </div>
        )}
        {gate && !gate.canExport && (
          <div className="warnbox">
            检测到 {gate.blockingIds.length} 题阻断（S3，如答案与原文冲突 / 内容安全），导出前需人工处理或重生成；明细见下方。
          </div>
        )}
        {details.length ? (
          <div className="errorbox">
            <div className="errorbox__head">
              <b>审核失败 / 降级详情</b>
              <Tag tone="fail">{details.length} 项</Tag>
            </div>
            <div className="errorbox__summary">
              {summarize(details).map((g) => (
                <div key={g.kind} className="errorbox__row">
                  <Tag tone={KIND_TONE[g.kind] ?? 'warn'}>{g.kind}</Tag>
                  <span>{g.count} 项：{g.message}</span>
                </div>
              ))}
            </div>
            <details className="errorbox__details">
              <summary>查看逐项上下文</summary>
              <ul>
                {details.map((e, i) => (
                  <li key={i} className="errorbox__item">
                    <Tag tone={KIND_TONE[e.kind] ?? 'warn'}>{e.kind}</Tag>
                    <span className="errorbox__msg">{e.message}</span>
                    {typeof e.context?.rawPreview === 'string' && (
                      <div className="muted errorbox__stem">模型返回片段：{e.context.rawPreview}</div>
                    )}
                    {e.context?.missingCount != null && (
                      <span className="muted"> · 漏判 {String(e.context.missingCount)} 题</span>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        ) : null}
      </Card>

      {reviewReasoning && (
        <ReasoningPanel
          title="审核推理过程（实时）"
          desc="hy3 为推理模型，下方展示整批审核时的 reasoning 内容（流式更新；刷新 / 重置后清空）。可用于追踪模型审核判断依据。点击「复制 / 下载」可导出全部推理文本。"
          entries={[{ id: '审核', text: reviewReasoning }]}
          tone="review"
        />
      )}

      {reviewResult && (
        <Card title="审核明细" desc="逐题 verdict 与理由。">
          <div className="reviewlist">
            {b.quiz.filter(Boolean).map((q) => {
              const r = reviewMap.get(q.id)
              return (
                <div key={q.id} className="reviewitem">
                  <div className="reviewitem__head">
                    <span className="reviewitem__stem">{q.stem}</span>
                    {r ? <VerdictBadge verdict={r.verdict} /> : <Tag>未审核</Tag>}
                    {r?.severity && <Tag tone={SEV_TONE[r.severity]}>{SEV_LABEL[r.severity]}</Tag>}
                  </div>
                  {r?.issues && r.issues.length > 0 && (
                    <div className="reviewitem__issues">
                      {r.issues.map((it, i) => (
                        <Tag key={i} tone={it.fixable ? 'warn' : it.severity === 'S3' ? 'fail' : 'info'}>
                          {ISSUE_LABEL[it.code] ?? it.code}
                          {it.fixable ? '·可修' : ''}
                        </Tag>
                      ))}
                    </div>
                  )}
                  {r?.reason && <div className="reviewitem__reason">{r.reason}</div>}
                </div>
              )
            })}
          </div>
        </Card>
      )}
    </div>
  )
}
