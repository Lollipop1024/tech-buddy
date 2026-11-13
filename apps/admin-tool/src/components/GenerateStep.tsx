import React, { useState, useMemo } from 'react'
import { useApp } from '../state/store'
import { Card, Button, Tag, Stat, ProgressBar, Empty, ReasoningPanel } from './ui'
import { previewKindDistribution } from '../llm/generateQuiz'
import type { LLMError } from '../llm/client'

// 错误类型 → 展示色调：网络 / HTTP 类为阻断性（fail），其余为警示（warn）
const KIND_TONE: Record<string, 'fail' | 'warn' | 'info'> = {
  network: 'fail',
  http: 'fail',
  parse: 'warn',
  config: 'warn',
  validate: 'warn',
  unknown: 'warn'
}

interface DetailGroup {
  kind: string
  count: number
  message: string
}

// 按错误类型分组汇总，避免 N 条重复堆栈刷屏（如整批 401 只汇总为「http：N 项」）
function summarize(details: LLMError[]): DetailGroup[] {
  const m = new Map<string, DetailGroup>()
  for (const d of details) {
    const g = m.get(d.kind)
    if (g) g.count += 1
    else m.set(d.kind, { kind: d.kind, count: 1, message: d.message })
  }
  return [...m.values()]
}

export function GenerateStep() {
  const { parseResult, genResult, doGenerate, running, reasoning, settings } = useApp()
  const [prog, setProg] = useState<{ d: number; t: number } | null>(null)

  if (!parseResult) return <Empty hint="请先完成解析（步骤①）。" />

  const onGen = async () => {
    setProg(null)
    await doGenerate((d, t) => setProg({ d, t }))
    setProg(null)
  }

  const b = genResult?.bundle ?? parseResult.bundle
  const usedLLM = genResult?.usedLLM
  const details = genResult?.errorsDetail ?? []

  // 生成前题型分布预览：基于当前题库 bank 与配置的多选比例，预测单/多选题数（确定性、与 pickKind 同一套决策）
  const dist = useMemo(
    () => previewKindDistribution(b.bank, settings.multipleRatio ?? 0.3),
    [b, settings.multipleRatio]
  )

  return (
    <div className="step">
      <Card
        title="② 生成练习题"
        desc="基于保真题库生成练习选择题（数据集 B）。正确项由程序直引原文（保真），干扰项优先 LLM 生成、未配置时回退规则版。"
        actions={<Button onClick={onGen} disabled={!!running}>{running || '生成练习题'}</Button>}
      >
        {prog && <ProgressBar done={prog.d} total={prog.t} />}
        <div className="stats">
          <Stat label="练习题" value={b.counts.quiz} />
          <Stat label="生成模式" value={usedLLM ? 'LLM' : genResult ? '规则版' : '占位'} />
        </div>
        <div className="kdist" style={{ marginTop: 12 }}>
          <div className="muted" style={{ marginBottom: 6 }}>
            题型分布预览（基于当前题库与多选比例 {Math.round((settings.multipleRatio ?? 0.3) * 100)}%，生成前预测）：
          </div>
          <div className="stats">
            <Stat label="单选(预测)" value={dist.single} />
            <Stat label="多选(预测)" value={dist.multiple} />
            <Stat label="强制多选" value={dist.forcedMultiple} hint="原文含多个要点" />
          </div>
          <div className="muted" style={{ marginTop: 6 }}>
            注：实际多选数可能因模型未给出足够正确项而略低于预测。
          </div>
        </div>
        {details.length ? (
          <div className="errorbox">
            <div className="errorbox__head">
              <b>生成失败 / 降级详情</b>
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
                    {e.context?.unitId != null && (
                      <span className="muted"> · 单元 {String(e.context.unitId)}</span>
                    )}
                    {typeof e.context?.stem === 'string' && (
                      <div className="muted errorbox__stem">题干：{e.context.stem}</div>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        ) : null}
      </Card>

      {Object.keys(reasoning).length > 0 && (
        <ReasoningPanel
          title="模型推理过程（实时）"
          desc="hy3 为推理模型，下方展示各题生成时的 reasoning 内容（流式更新；刷新 / 重置后清空）。可用于追踪模型判断依据。点击「复制 / 下载」可导出全部推理文本。"
          entries={Object.entries(reasoning).map(([id, text]) => ({ id, text }))}
          tone="generate"
        />
      )}

      <Card
        title="练习题预览"
        desc="正确项带绿色「正确」标记（多选题会有多个正确项）；「保真」= 逐字引用原文，「生成」= 由模型标注。"
      >
        {!genResult && (
          <div className="infobox">
            <b>当前显示的是①解析产生的占位题，尚未执行②生成。</b>
            占位题的正确项固定取原文答案首句（源文档答案为 <code>**</code> 等占位符时就显示成占位符），
            选项固定为「A 正确 + B 占位干扰项」，<b>不是最终题目</b>。点击上方「生成练习题」后，
            会由 LLM 依据题干补全正确项、生成完整选项集并打乱顺序，正确项不再固定 A。
          </div>
        )}
        <div className="quizlist">
          {b.quiz.filter(Boolean).slice(0, 20).map((q) => {
            // 多选题可能有多个正确项，不能只看 answerKeys[0]
            const correctKeys = new Set<string>(q.answerKeys || [])
            return (
              <div key={q.id} className="quizcard">
                <div className="quizcard__stem">{q.stem}</div>
                <div className="quizcard__opts">
                  {q.options.map((o) => {
                    const isCorrect = correctKeys.has(o.key)
                    return (
                      <div key={o.key} className={`opt${isCorrect ? ' opt--correct' : ''}`}>
                        <span className="opt__key">{o.key}</span>
                        <span className="opt__text">{o.text}</span>
                        {isCorrect && (
                          <span style={{ color: '#22c55e', fontWeight: 600, fontSize: 12 }}>正确</span>
                        )}
                        {o.origin === 'source' && <Tag tone="source">保真</Tag>}
                        {o.origin === 'llm' && <Tag tone="llm">生成</Tag>}
                      </div>
                    )
                  })}
                </div>
                <div className="quizcard__meta">
                  <Tag tone="default">{q.kind === 'multiple' ? '多选' : '单选'}</Tag>
                  {q.generation.method === 'placeholder' && <Tag tone="warn">占位·待生成</Tag>}
                  <Tag tone={q.generation.method === 'llm' ? 'llm' : q.generation.method === 'rule-based' ? 'rule' : 'default'}>
                    {q.generation.method}
                  </Tag>
                  <span className="muted">置信 {q.generation.confidence}</span>
                </div>
              </div>
            )
          })}
          {b.quiz.filter(Boolean).length > 20 && (
            <div className="muted">… 其余 {b.quiz.filter(Boolean).length - 20} 题</div>
          )}
        </div>
      </Card>
    </div>
  )
}
