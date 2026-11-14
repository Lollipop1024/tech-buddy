// LLM 审核练习题：语义层质量闸门（题型合理 / 干扰项偏离 / 同义 / 泄题 / 内容安全）。
// 取消人工复审后，此环节替代人工语义判断；未配置 LLM 时返回空（由 selfCheck 程序校验兜底）。
import type { BundleManifest } from '../../../../shared/src/types'
import { chatCompletion, extractJson, LLMRequestError, type LLMError } from './client'
import { isLLMConfigured, type LLMSettings } from './settings'
import { DIRECTIONS, isMixedSection } from '../../../../shared/src/direction'

const SYSTEM = `你是题库质量审核员。给定若干选择题的题目、选项、标准答案与对应真题原文答案，请逐题判断质量。
检查项：题型是否合理（单选须有且仅有 1 个正确项，多选须有 2 个及以上正确项）；正确项是否确实正确、多选题是否漏标了其他同样成立的情形；干扰项是否偏离题意、是否与正确项同义/重复、是否引入题外概念；是否泄题（正确项文本泄露在题干中）；内容是否安全合规；方向归属(categoryKey)是否与题目实际考点相符。
方向取值仅四种：frontend(前端：Vue/React/CSS/浏览器)、backend(后端：Java/JVM/Spring/数据库/中间件)、ai(AI：大模型/RAG/Agent/Prompt)、scenario(场景题：系统设计/高并发/故障排查等开放设计题)。对混合章节题依据「题干+答案」实际内容判断方向；不符则输出正确 categoryKey，否则原样返回。

输入含两类条目：#Q 开头是选择题质量审核；#D 开头是混合章节方向复核（verdict 固定 pass，重点是按内容给出正确 categoryKey）。

对每个 #Q 项输出一项，字段如下：
- "id": 题 id
- "verdict": pass | warn | fail
- "severity": S1 | S2 | S3，定义：
    S1 提示：不影响正确性的质量瑕疵（如干扰项略偏离题意），仍可导出的低优先级问题；
    S2 可修复：客观、可机械修正且不改变正确答案语义的缺陷；
    S3 阻断：答案错误或缺失、与真题原文冲突、内容安全违规、无法判定——禁止自动修正，必须人工或重生成。
- "issues": 问题列表，每项 {"code": 问题码, "severity": 同 severity, "message": 简短描述, "fixable": 布尔}。
    允许的问题码：direction-mismatch, answer-key-mismatch, multi-missing-correct, extra-wrong-key, dup-option, same-meaning-option, option-count, kind-mismatch, stem-leak, distractor-offtopic, source-conflict, no-correct-option, content-safety, missing-review。
    fixable 仅当 severity=S2 且属于可机械修正的问题码时为 true；distractor-offtopic、source-conflict、no-correct-option、content-safety 永远 false（即使 severity 同值）。
- "reason": 简短理由。
verdict=pass 可不给 issues；verdict=warn 对应 severity=S1；verdict=fail 对应 severity=S2（可修复）或 S3（阻断），按上述定义判定。

对 #D 项：verdict 固定 pass；若与给定方向不同，输出正确 categoryKey，并在 issues 给 [{"code":"direction-mismatch","severity":"S2","message":"方向归属与内容不符","fixable":true}]。
仅输出 JSON 数组，不要额外解释。请直接作答、无需逐步推理。`

export type ReviewSeverity = 'S1' | 'S2' | 'S3'

export type IssueCode =
  | 'direction-mismatch'
  | 'answer-key-mismatch'
  | 'multi-missing-correct'
  | 'extra-wrong-key'
  | 'dup-option'
  | 'same-meaning-option'
  | 'option-count'
  | 'kind-mismatch'
  | 'stem-leak'
  | 'distractor-offtopic'
  | 'source-conflict'
  | 'no-correct-option'
  | 'content-safety'
  | 'missing-review'

export interface ReviewIssue {
  code: IssueCode
  severity: ReviewSeverity
  message: string
  /** 是否可机械修正（仅 S2 且属白名单问题码时为 true） */
  fixable: boolean
}

export interface QuizPatch {
  stem?: string
  options?: { key: string; text: string }[]
  answerKeys?: string[]
  kind?: 'single' | 'multiple'
}

export interface ReviewFix {
  id: string
  code: IssueCode
  before: QuizPatch
  after: QuizPatch
  evidence: string
  confidence: number
  applied: boolean
  rollback?: { at: number; reason: string }
}

const SEVERITIES = ['S1', 'S2', 'S3'] as const
const ISSUE_CODES = new Set<IssueCode>([
  'direction-mismatch',
  'answer-key-mismatch',
  'multi-missing-correct',
  'extra-wrong-key',
  'dup-option',
  'same-meaning-option',
  'option-count',
  'kind-mismatch',
  'stem-leak',
  'distractor-offtopic',
  'source-conflict',
  'no-correct-option',
  'content-safety',
  'missing-review'
])

export interface ReviewItem {
  id: string
  verdict: 'pass' | 'warn' | 'fail'
  reason: string
  /** 题目文本，供解析器/审核页直接展示失败明细，无需再按 id 反查 */
  stem?: string
  /** LLM 建议方向（仅当与当前方向不同且题目来自混合章节时才应用） */
  suggestedCategory?: string
  /** 方向判定依据 */
  directionReason?: string
  /** 最高严重等级（取 issues 中最高，或按 verdict 推导） */
  severity?: ReviewSeverity
  /** 结构化问题列表（Phase 1 起提供） */
  issues?: ReviewIssue[]
  /** 是否存在可机械修正的问题（S2） */
  fixable?: boolean
  /** 是否已被自动修正（Phase 2 落地） */
  fixed?: boolean
}

/** 方向校验与修正明细 */
export interface DirectionReview {
  id: string
  stem: string
  part: string
  from: string
  to: string
  reason: string
  applied: boolean
}

export interface ReviewResult {
  reviews: ReviewItem[]
  usedLLM: boolean
  errors: string[]
  // 结构化失败明细：供 UI 分类展示「错误类型 / 错误信息 / 相关上下文」
  errorsDetail: LLMError[]
  /** LLM 对混合章节题的方向校验/修正结果 */
  directionReviews: DirectionReview[]
  /** 分级汇总（S1/S2/S3 处置计数），Phase 1 起提供 */
  summary?: {
    pass: number
    warn: number
    failFixable: number
    failBlocking: number
    autoFixed: number
    rolledBack: number
  }
  /** 导出闸门：存在未处理 S3 阻断时 canExport=false（Phase 3 才真正拦截导出） */
  gate?: { canExport: boolean; blockingIds: string[] }
  /** 自动修正记录（Phase 2 落地），Phase 1 暂为空 */
  fixes?: ReviewFix[]
}

/** 由 reviews 推导分级汇总与导出闸门（S3 视为阻断） */
export function buildSummaryAndGate(reviews: ReviewItem[]) {
  let pass = 0
  let warn = 0
  let failFixable = 0
  let failBlocking = 0
  const blockingIds: string[] = []
  for (const r of reviews) {
    if (r.verdict === 'pass') pass++
    else if (r.verdict === 'warn') warn++
    else if (r.verdict === 'fail') {
      if (r.severity === 'S3') {
        failBlocking++
        blockingIds.push(r.id)
      } else failFixable++
    }
  }
  return {
    summary: { pass, warn, failFixable, failBlocking, autoFixed: 0, rolledBack: 0 },
    gate: { canExport: blockingIds.length === 0, blockingIds }
  }
}

export async function reviewQuizForBundle(
  bundle: BundleManifest,
  settings: LLMSettings,
  onProgress?: (done: number, total: number) => void,
  // 逐题日志回调：审核不通过（fail）的题实时上报 reason，便于定位
  onLog?: (message: string, opts?: { level?: 'info' | 'warn' | 'error' | 'debug'; detail?: string }) => void,
  // 整批推理回调：hy3 推理模型的 reasoning 实时上屏，便于追踪审核判断依据
  onReasoning?: (text: string) => void
): Promise<ReviewResult> {
  const empty: ReviewResult = {
    reviews: [], usedLLM: false, errors: [], errorsDetail: [], directionReviews: []
  }
  if (!isLLMConfigured(settings)) return empty
  const bankByUnit = new Map(bundle.bank.map((u) => [u.unitId, u]))
  const topicById = new Map(bundle.topics.map((t) => [t.id, t]))
  const items = bundle.quiz.map((q) => {
    const src = bankByUnit.get(q.unitId)
    // 关键修复：审核必须看到「正确选项的文本内容」，否则模型只拿到 key（如 "A"）而无从判断，
    // 会误判「缺少正确选项」并将整批判 fail。这里把 answerKeys 对应的选项原文拼出。
    const correctText = q.options
      .filter((o) => q.answerKeys.includes(o.key))
      .map((o) => `${o.key}. ${o.text}`)
      .join(' / ')
    const part = String(topicById.get(src?.topicId ?? '')?.name ?? '')
    return {
      id: q.id,
      kind: q.kind,
      stem: q.stem,
      part,
      categoryKey: q.categoryKey,
      // 只有混合章节题需要做方向二次校验；章节名已明确的题不交给 LLM 推翻
      mixed: isMixedSection(part),
      options: q.options.map((o) => `${o.key}. ${o.text}`).join(' / '),
      answer: q.answerKeys.join(','),
      correct: correctText,
      source: src ? `${src.answer}\n${src.analysis}` : ''
    }
  })
  // 方向复核项：混合章节的「全部」bank 单元，包含被原样保留、不进 quiz 的场景题。
  // 否则这些题没有选择题，就永远得不到 LLM 方向校验与修正。
  const directionItems = bundle.bank
    .map((u: any) => {
      const part = String(topicById.get(u.topicId)?.name ?? '')
      return { id: u.unitId, stem: String(u.stem ?? ''), part, categoryKey: String(u.categoryKey ?? ''), source: `${u.answer ?? ''}\n${u.analysis ?? ''}` }
    })
    .filter((u) => isMixedSection(u.part))

  const user = [
    '【第一部分：选择题质量审核】',
    ...items.map(
      (it, idx) =>
        `#Q${idx + 1} id=${it.id}\n题型：${
          it.kind === 'multiple' ? '多选题（有多个正确选项）' : '单选题（唯一正确选项）'
        }\n章节：${it.part}\n当前方向：${it.categoryKey}\n题干：${it.stem}\n选项：${it.options}\n正确选项：${it.answer}（${it.correct}）\n真题原文答案：${it.source}`
    ),
    directionItems.length > 0 ? '【第二部分：混合章节方向归属复核（依据题干与答案实际内容判定）】' : '',
    ...directionItems.map(
      (it, idx) =>
        `#D${idx + 1} id=${it.id}\n章节：${it.part}\n当前方向：${it.categoryKey}\n题干：${it.stem}\n原文答案：${it.source.slice(0, 400)}`
    )
  ].filter(Boolean).join('\n\n')

  const errors: string[] = []
  const errorsDetail: LLMError[] = []
  const directionReviews: DirectionReview[] = []
  let reviews: ReviewItem[] = []
  try {
    let reasoningAcc = ''
    const { content } = await chatCompletion(
      settings,
      [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: user }
      ],
      // hy3 为推理模型，reasoning 会占用大量 token；审核覆盖整批题目，
      // 给足预算（至少 8192）避免 reasoning 占满导致空回复（上游 502）。
      // 同时开启流式 + onDelta 实时捕获 reasoning，供 UI 展示审核推理过程。
      {
        maxTokens: Math.max(settings.maxTokens, 8192),
        stream: true,
        onDelta: (d) => {
          if (d.reasoningDelta) {
            reasoningAcc += d.reasoningDelta
            onReasoning?.(reasoningAcc)
          }
        }
      }
    )
    const parsed = extractJson<unknown>(content)
    if (Array.isArray(parsed)) {
      const map = new Map<string, any>()
      for (const r of parsed) map.set(String((r as any).id ?? ''), r)
      reviews = items.map((it) => {
        const raw = map.get(it.id) as any
        if (!raw)
          return {
            id: it.id,
            verdict: 'warn' as const,
            reason: '未返回审核结果',
            stem: it.stem,
            severity: 'S1' as const,
            issues: [{ code: 'missing-review', severity: 'S1', message: '模型漏判', fixable: false }]
          }
        const v = String(raw.verdict ?? 'warn')
        const verdict = (['pass', 'warn', 'fail'].includes(v) ? v : 'warn') as ReviewItem['verdict']
        const reason = String(raw.reason ?? '')
        const suggested = String(raw.categoryKey ?? '')
        const validSuggestion = DIRECTIONS.includes(suggested as any)
        const sevRaw = String(raw.severity ?? '')
        const severity = (SEVERITIES as readonly string[]).includes(sevRaw)
          ? (sevRaw as ReviewSeverity)
          : verdict === 'pass' || verdict === 'warn'
          ? 'S1'
          : 'S2'
        const issues: ReviewIssue[] = []
        if (Array.isArray(raw.issues)) {
          for (const it2 of raw.issues as any[]) {
            const code = String(it2?.code ?? '')
            if (!ISSUE_CODES.has(code as IssueCode)) continue
            const is = String(it2?.severity ?? severity)
            const iss = (SEVERITIES as readonly string[]).includes(is) ? (is as ReviewSeverity) : severity
            issues.push({
              code: code as IssueCode,
              severity: iss,
              message: String(it2?.message ?? ''),
              fixable: Boolean(it2?.fixable) && iss === 'S2'
            })
          }
        }
        const fixable =
          (typeof raw.fixable === 'boolean' ? raw.fixable : issues.some((i) => i.fixable)) &&
          severity === 'S2'
        return {
          id: it.id,
          verdict,
          reason,
          stem: it.stem,
          severity,
          issues: issues.length ? issues : undefined,
          fixable: fixable || undefined,
          ...(validSuggestion ? { suggestedCategory: suggested } : {})
        } as ReviewItem
      })
      // 方向修正：以「混合章节全部 bank 单元」为口径（#D 项），
      // 覆盖被原样保留、不进 quiz 的场景题；去重避免 Q/D 同 id 重复记录。
      const seenDirectionIds = new Set<string>()
      for (const it of directionItems) {
        if (seenDirectionIds.has(it.id)) continue
        seenDirectionIds.add(it.id)
        const raw = map.get(it.id) as any
        if (!raw) continue
        const suggested = String(raw.categoryKey ?? '')
        if (!DIRECTIONS.includes(suggested as any) || suggested === it.categoryKey) continue
        directionReviews.push({
          id: it.id,
          stem: it.stem,
          part: it.part,
          from: it.categoryKey,
          to: suggested,
          reason: String(raw.reason ?? '') || 'LLM 判定方向归属与题目内容不符',
          applied: true
        })
      }
      // 方向修正汇总（不逐题刷屏）
      if (directionReviews.length > 0) {
        onLog?.(`方向校验：混合章节 ${directionItems.length} 题中修正 ${directionReviews.length} 题归属`, {
          level: 'info'
        })
        directionReviews.forEach((d) => onLog?.(`题 ${d.id} 方向 ${d.from} → ${d.to}：${d.reason}`, { level: 'info' }))
      }
      // 逐题失败原因实时入日志，便于定位（pass/warn 不刷屏）
      reviews.forEach((r) => {
        if (r.verdict === 'fail') onLog?.(`题 ${r.id} 审核不通过：${r.reason}`, { level: 'warn' })
      })
      // 模型漏判部分题：聚合为一条 unknown 类明细（避免逐题刷屏）
      const missing = reviews.filter((r) => r.reason === '未返回审核结果').length
      if (missing > 0) {
        errorsDetail.push({
          kind: 'unknown',
          message: `${missing} 题未返回审核结果（模型漏判）`,
          context: { missingCount: missing }
        })
      }
    } else {
      errors.push('LLM 审核返回无法解析为 JSON 数组')
      errorsDetail.push({
        kind: 'parse',
        message: 'LLM 审核返回无法解析为 JSON 数组',
        context: { rawPreview: content.slice(0, 200) }
      })
      reviews = items.map((it) => ({ id: it.id, verdict: 'warn', reason: '解析失败', stem: it.stem }))
    }
  } catch (e) {
    // 网络 / HTTP 类错误由 LLMRequestError 携带分类，其余归 unknown
    const kind: LLMError['kind'] = e instanceof LLMRequestError ? e.kind : 'unknown'
    const msg = (e as Error).message
    errors.push(`审核调用失败：${msg}`)
    errorsDetail.push({ kind, message: msg, context: {} })
    reviews = items.map((it) => ({ id: it.id, verdict: 'warn', reason: '调用失败', stem: it.stem }))
  }
  const { summary, gate } = buildSummaryAndGate(reviews)
  onProgress?.(1, 1)
  return { reviews, usedLLM: true, errors, errorsDetail, directionReviews, summary, gate }
}

/**
 * 把 LLM 审核确认的方向修正落回 Bundle。
 * 同步更新 bank / quiz 的 categoryKey 与 topicId，并重建 topics（按「章节::方向」），
 * 保证 validateBundle 的引用完整性（unit.topicId 必须命中 topic）与 counts.topics 一致。
 * @returns 新 Bundle（不改原对象）与实际应用的修正条目
 */
export function applyDirectionCorrections(
  bundle: BundleManifest,
  corrections: DirectionReview[]
): { bundle: BundleManifest; applied: DirectionReview[] } {
  const applicable = corrections.filter((c) => c.applied && DIRECTIONS.includes(c.to as any))
  if (!applicable.length) return { bundle, applied: [] }
  const changeByUnit = new Map(applicable.map((c) => [c.id, c]))
  const topicById = new Map(bundle.topics.map((t) => [t.id, t]))
  const docId = bundle.docId

  const bank = bundle.bank.map((u: any) => {
    const c = changeByUnit.get(u.unitId)
    if (!c) return u
    const oldTopic: any = topicById.get(u.topicId)
    // topic.name 在混合章节带「（方向）」后缀，需还原成原始章节名
    const part = String(oldTopic?.name ?? u.topicId)
      .replace(/（(?:前端|后端|AI|场景题)）$/, '')
      .replace(new RegExp(`^${docId}::`), '')
    return {
      ...u,
      categoryKey: c.to,
      topicId: `${docId}::${part}::${c.to}`
    }
  })

  const quiz = bundle.quiz.map((q: any) => {
    const c = changeByUnit.get(q.id)
    if (!c) return q
    const unit = bank.find((u: any) => u.unitId === q.id)
    return { ...q, categoryKey: c.to, ...(unit ? { topicId: unit.topicId } : {}) }
  })

  // 重建 topics：保留未受影响的原 topic，新增修正后方向对应的 topic
  const topics = bundle.topics.map((t) => ({ ...t }))
  const topicKeys = new Set(topics.map((t) => t.id))
  for (const u of bank as any[]) {
    if (topicKeys.has(u.topicId)) continue
    topicKeys.add(u.topicId)
    const c = changeByUnit.get(u.unitId)
    const part = u.topicId.slice(`${docId}::`.length).replace(/::[^:]+$/, '')
    topics.push({
      id: u.topicId,
      name: `${part}（${c?.to ?? u.categoryKey}）`,
      categoryKey: u.categoryKey,
      partOrder: 1,
      docId
    } as any)
  }

  return {
    bundle: {
      ...bundle,
      bank,
      quiz,
      topics,
      counts: { ...bundle.counts, topics: topics.length }
    } as BundleManifest,
    applied: applicable
  }
}
