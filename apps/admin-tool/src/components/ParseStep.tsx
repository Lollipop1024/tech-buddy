import React, { useState } from 'react'
import { useApp } from '../state/store'
import { Card, Button, Field, Stat, Tag, Empty, ProgressBar } from './ui'

export function ParseStep() {
  const { markdown, setMarkdown, fileName, doParse, running, parseResult, genResult, reviewResult } = useApp()
  const [dragOver, setDragOver] = useState(false)

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    const r = new FileReader()
    r.onload = () => setMarkdown(String(r.result || ''), f.name)
    r.readAsText(f)
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const f = e.dataTransfer.files?.[0]
    if (!f) return
    const r = new FileReader()
    r.onload = () => setMarkdown(String(r.result || ''), f.name)
    r.readAsText(f)
  }

  const b = parseResult?.bundle

  // 流水线统计：以「保真题库 bank」为总题数口径，生成/审核结果各自独立计数。
  // reviewResult.reviews 里的 stem 由审核层写入；兼容旧工作区数据（无 stem）时按 id 反查题干。
  const genQuiz = genResult?.bundle.quiz ?? []
  const stemById = new Map(genQuiz.map((q) => [q.id, q.stem]))
  const llmGenerated = genQuiz.filter((q) => q.generation?.method === 'llm').length
  const reviews = reviewResult?.reviews ?? []
  const failedReviews = reviews.filter((r) => r.verdict === 'fail')
  const direction = parseResult?.report?.direction
  const directionReviews = reviewResult?.directionReviews ?? []

  return (
    <div className="step">
      <Card
        title="① 解析真题 Markdown"
        desc="粘贴或上传题库源文档（A-*.md 结构）。本地解析为保真题库（数据集 A），原文逐字不丢、不改写。"
        actions={<Button onClick={doParse} disabled={!!running}>{running || '开始解析'}</Button>}
      >
        {running && <ProgressBar indeterminate />}
        <div className="row gap wrap">
          <Field label="源文件">
            <input type="file" accept=".md,.markdown,.txt" onChange={onFile} className="input" />
          </Field>
          <span className="muted self-end">{fileName} · {markdown.length} 字符</span>
        </div>
        <div
          className={`dropzone${dragOver ? ' dropzone--over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          <textarea
            className="textarea"
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
            placeholder="在此粘贴 Markdown 内容，或将 .md 文件拖拽到此处…"
            rows={14}
          />
        </div>
      </Card>

      {b && (
        <Card
          title="解析结果"
          desc="保真层输出（数据集 A / 题库）。"
        >
          <div className="stats">
            <Stat label="题库单元" value={b.counts.units} />
            <Stat label="占位题" value={b.counts.quiz} hint="待生成练习题" />
            <Stat label="跳过(无答案)" value={b.counts.skipped} />
            <Stat label="专题" value={b.counts.topics} />
          </div>
          <div className="row wrap gap">
            {b.categories.map((c) => (
              <Tag key={c.key} tone={c.key === 'backend' ? 'info' : 'default'}>
                {c.name}
              </Tag>
            ))}
          </div>
          {parseResult?.report?.warnings?.length ? (
            <div className="warnbox">
              <b>解析提示：</b>
              <ul>
                {parseResult.report.warnings.map((w: string, i: number) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {(parseResult?.report?.filteredNonQuiz?.length ?? 0) > 0 && (
            <details className="errorbox__details">
              <summary>已过滤 {parseResult.report.filteredNonQuiz.length} 条非面试题内容（点击查看明细）</summary>
              <ul>
                {parseResult.report.filteredNonQuiz.map((x: { title: string; reason: string }, i: number) => (
                  <li key={i} className="errorbox__item">
                    <Tag tone="warn">{x.reason}</Tag>
                    <span className="errorbox__msg">{x.title}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="preview">
            {b.bank.slice(0, 6).map((u) => (
              <div key={u.unitId} className="preview__item">
                <div className="preview__title">{u.title}</div>
                <div className="preview__meta">
                  #{u.order} · {u.categoryKey} · {u.difficulty} · {u.tags.join(' ')}
                </div>
              </div>
            ))}
            {b.bank.length > 6 && <div className="muted">… 其余 {b.bank.length - 6} 条</div>}
          </div>
        </Card>
      )}

      {b && (
        <Card
          title="流水线统计"
          desc="题库总题数以保真题库 bank 为准；场景题原样保留、不生成选择题；LLM 生成/审核数字随②③④步骤执行更新。"
        >
          <div className="stats">
            <Stat label="题库总题数" value={b.bank.length} />
            <Stat label="LLM 生成题数" value={llmGenerated} hint={genResult ? 'method=llm' : '②尚未生成'} />
            <Stat label="LLM 审核失败题数" value={failedReviews.length} hint={reviewResult ? 'verdict=fail' : '③尚未审核'} />
            <Stat label="场景题原样保留" value={direction?.scenarioPreserved ?? 0} hint="不由 LLM 出题" />
          </div>

          {failedReviews.length > 0 && (
            <div className="errorbox">
              <div className="errorbox__head">
                <b>审核失败题目与原因（{failedReviews.length} 题）</b>
                <Tag tone="fail">需处理</Tag>
              </div>
              <ul>
                {failedReviews.map((r) => (
                  <li key={r.id} className="errorbox__item">
                    <span className="errorbox__msg">{r.stem || stemById.get(r.id) || r.id}</span>
                    <div className="muted errorbox__stem">失败原因：{r.reason || '未说明'}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {reviewResult && failedReviews.length === 0 && (
            <div className="okbox">③ LLM 审核完成，无失败题目。</div>
          )}

          {direction && (
            <div className="infobox">
              <b>方向归属：</b>文档声明「{direction.declared}」 ·
              前端 {direction.stats.frontend} / 后端 {direction.stats.backend} /
              AI {direction.stats.ai} / 场景题 {direction.stats.scenario} 题 ·
              混合章节逐题判定 {direction.mixedCount} 题 · 方向不匹配已校正 {direction.corrections.length} 题
            </div>
          )}
          {(direction?.corrections?.length ?? 0) > 0 && (
            <details className="errorbox__details">
              <summary>文档方向不匹配：已校正 {direction.corrections.length} 题（点击查看明细）</summary>
              <ul>
                {direction.corrections.map((c: any, i: number) => (
                  <li key={i} className="errorbox__item">
                    <Tag tone="warn">{c.declared} → {c.final}</Tag>
                    <span className="errorbox__msg">{c.title}</span>
                    <div className="muted errorbox__stem">章节：{c.part} · {c.reason}</div>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {directionReviews.length > 0 && (
            <details className="errorbox__details">
              <summary>LLM 审核方向修正 {directionReviews.length} 题（点击查看明细）</summary>
              <ul>
                {directionReviews.map((d: any, i: number) => (
                  <li key={i} className="errorbox__item">
                    <Tag tone="info">{d.from} → {d.to}</Tag>
                    <span className="errorbox__msg">{d.stem}</span>
                    <div className="muted errorbox__stem">章节：{d.part} · {d.reason}</div>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Card>
      )}

      {!parseResult && <Empty hint="粘贴或上传 Markdown 后点击「开始解析」。" />}
    </div>
  )
}
