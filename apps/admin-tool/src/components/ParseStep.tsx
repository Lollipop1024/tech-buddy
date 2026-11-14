import React, { useRef, useState } from 'react'
import { useApp } from '../state/store'
import { Card, Button, Stat, Tag, ProgressBar } from './ui'

const CAT_LABEL: Record<string, string> = { frontend: '前端', backend: '后端', ai: 'AI', scenario: '场景题' }
const CAT_TONE = { frontend: 'info' as const, backend: 'pass' as const, ai: 'llm' as const, scenario: 'warn' as const }
const DIFF_LABEL: Record<string, string> = { easy: '简单', medium: '中等', hard: '困难' }
const DIFF_TONE = { easy: 'pass' as const, medium: 'warn' as const, hard: 'fail' as const }

export function ParseStep() {
  const { markdown, setMarkdown, fileName, doParse, running, parseResult, genResult, reviewResult } = useApp()
  const [dragOver, setDragOver] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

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
        <div className="uploader">
          <input
            ref={fileRef}
            type="file"
            accept=".md,.markdown,.txt"
            className="uploader__input"
            onChange={onFile}
          />
          <div
            className={`uploader__drop${dragOver ? ' uploader__drop--over' : ''}`}
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
          >
            <svg className="uploader__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            <div className="uploader__title">点击选择，或将真题文件拖拽到此处</div>
            <div className="uploader__hint">支持 .md / .markdown / .txt（A-*.md 结构）</div>
          </div>

          {fileName ? (
            <div className="filecard">
              <svg className="filecard__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
              <div className="filecard__main">
                <div className="filecard__name">{fileName}</div>
                <div className="filecard__meta">{markdown.length} 字符</div>
              </div>
              <span className="filecard__status">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                已载入
              </span>
              <button type="button" className="filecard__remove" onClick={() => setMarkdown('', '')}>
                重新选择
              </button>
            </div>
          ) : (
            <div className="filecard filecard--empty">
              <div className="filecard__hint">尚未选择文件 · 可直接在下方粘贴或编辑内容</div>
            </div>
          )}

          <textarea
            className="textarea"
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
            placeholder="在此粘贴或编辑 Markdown 内容…"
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
              <Tag key={c.key} tone={CAT_TONE[c.key] ?? 'info'}>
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
                <span className={`preview__dot preview__dot--${u.categoryKey}`} />
                <div className="preview__main">
                  <div className="preview__title">{u.title || '（无标题）'}</div>
                  <div className="preview__meta">
                    <Tag tone="info">{CAT_LABEL[u.categoryKey] ?? u.categoryKey}</Tag>
                    <Tag tone={DIFF_TONE[u.difficulty]}>{DIFF_LABEL[u.difficulty] ?? u.difficulty}</Tag>
                    {u.tags.slice(0, 3).map((t) => (
                      <Tag key={t}>{t}</Tag>
                    ))}
                  </div>
                </div>
                <div className="preview__order">#{u.order}</div>
              </div>
            ))}
            {b.bank.length > 6 && (
              <div className="muted preview__more">… 其余 {b.bank.length - 6} 条（详见「② 题库管理」）</div>
            )}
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
    </div>
  )
}
