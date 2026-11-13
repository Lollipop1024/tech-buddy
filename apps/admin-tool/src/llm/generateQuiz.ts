// LLM 生成练习题：正确项与干扰项均由 LLM 产出并标注 correct，程序负责「保真优先 + 题型分配 + 选项打乱」。
// 未配置 LLM 或调用失败时回退规则版（src/core/quiz-gen）。
// 本次增强：受控并行（并发池）+ 流式输出（边生成边返回）+ 推理内容捕获（onStream）+ 单选/多选题型分布。
import type { BundleManifest } from '../../../../shared/src/types'
import { chatCompletion, extractJson, LLMRequestError, type LLMError } from './client'
import { isLLMConfigured, type LLMSettings } from './settings'
import {
  buildDistractors,
  enhanceBundleQuizzes,
  answerLinesOf,
  isMeaningfulAnswerText,
  shuffleDeterministic,
  hashCode
} from '../../../../shared/src/quiz-gen'

const SYSTEM = `你是题库出题助手。根据一道技术面试题的题干与（可能存在的）标准答案原文，产出这道题的完整选项集合，并准确标注哪些选项正确。
仅输出 JSON：{"options":[{"text":"选项文本","correct":true},{"text":"选项文本","correct":false}]}
约束：
1. 共输出 4 个选项；其中 correct=true 的个数必须严格等于指定题型（单选=1，多选=2）；
2. 若提供了有效的「答案原文」，必须把它逐字作为某个 correct=true 的选项，不得改写、概括或只取片段；
3. 若「答案原文」缺失或为占位符（形如 **、无、暂无），请依据题干自行给出正确选项（单选 1 个、多选 2 个），内容必须准确、可独立成立；
4. 错误项须与考点同主题、表述完整但不正确，不得与正确项同义或重复，不得直接复述题干；
5. 各选项长度与风格对齐，避免"长度泄题"；
6. 不要输出任何额外说明。`

const OPTION_KEYS = 'ABCDEFGH'

// 受控并发上限：题型间相互独立，并行可把线性耗时压缩约 1/CONCURRENCY。
// 过高会触发上游速率限制 / 长尾超时；6 为兼顾速度与稳定性的默认值。
const DEFAULT_CONCURRENCY = 6

// 多选题目标占比（fallback 默认）：约 30%，保证题库题型多样（单选仍是主流，多选覆盖并列要点的题）。
// 实际值优先取配置页 multipleRatio，未配置时使用此默认。
const DEFAULT_MULTIPLE_RATIO = 0.3

interface LLMOption {
  text: string
  correct: boolean
}

function firstLine(t: string): string {
  return String(t || '').split('\n')[0].trim()
}

// 题型决策：原文答案有多个并列要点 → 天然多选；否则按 unitId 稳定哈希分配，
// 保证同一份文档每次生成的题型分布一致（可复现），且单选/多选都有覆盖。
// ratio 为多选题目标占比（0~1），由配置页 multipleRatio 注入，缺省用 DEFAULT_MULTIPLE_RATIO。
function pickKind(
  unitId: string,
  answerLines: string[],
  ratio: number = DEFAULT_MULTIPLE_RATIO
): 'single' | 'multiple' {
  if (answerLines.length >= 2) return 'multiple'
  return hashCode(unitId) % 100 < ratio * 100 ? 'multiple' : 'single'
}

// 解析 LLM 返回的选项集合，兼容多种字段命名；无法判定 correct 时一律视为干扰项（不猜正确项）。
function parseLLMOptions(parsed: any): LLMOption[] {
  const raw = Array.isArray(parsed?.options) ? parsed.options : []
  if (raw.length) {
    return raw
      .map((o: any) => {
        if (typeof o === 'string') return { text: o.trim(), correct: false }
        const text = String(o?.text ?? o?.option ?? o?.content ?? o?.answer ?? '').trim()
        const correct =
          o?.correct === true || o?.isCorrect === true || o?.is_correct === true || o?.answer === true
        return { text, correct }
      })
      .filter((o: LLMOption) => o.text.length > 0)
  }
  // 兼容旧格式 { distractors: [...] }（无正确项信息）
  if (Array.isArray(parsed?.distractors)) {
    return parsed.distractors
      .map((d: any) => ({ text: String(d).trim(), correct: false }))
      .filter((o: LLMOption) => o.text.length > 0)
  }
  return []
}

// 简易并发池：以游标方式复用固定数量 worker，避免一次性 Promise.all 打满连接
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++
      results[i] = await fn(items[i], i)
    }
  })
  await Promise.all(workers)
  return results
}

export interface GenResult {
  bundle: BundleManifest
  usedLLM: boolean
  errors: string[]
  // 结构化失败明细：供 UI 分类展示「错误类型 / 错误信息 / 相关上下文（单元、题干摘要）」
  errorsDetail: LLMError[]
}

export async function generateQuizForBundle(
  bundle: BundleManifest,
  settings: LLMSettings,
  onProgress?: (done: number, total: number) => void,
  // 流式推理回调：unitId + 截至目前的内容 / 推理累计，用于实时展示
  onStream?: (unitId: string, content: string, reasoning: string) => void,
  // 增量结果回调：每完成一个单元即回传当前累积 bundle，用于“边生成边返回”
  onPartial?: (partialBundle: BundleManifest) => void,
  // 逐单元日志回调：生成成功 / 降级 / 失败实时上报，便于定位
  onLog?: (message: string, opts?: { level?: 'info' | 'warn' | 'error' | 'debug'; detail?: string }) => void
): Promise<GenResult> {
  if (!isLLMConfigured(settings)) {
    return { bundle: enhanceBundleQuizzes(bundle) as BundleManifest, usedLLM: false, errors: [], errorsDetail: [] }
  }

  const quizByUnit = new Map(bundle.quiz.map((q) => [q.unitId, q]))
  const byCat = new Map<string, string[]>()
  for (const u of bundle.bank) {
    if (!byCat.has(u.categoryKey)) byCat.set(u.categoryKey, [])
    // 同源素材池只收「有意义的答案」：源文档的 ** / 无 / 暂无 等占位符若混入，
    // 会作为「同主题其他真题答案」出现在 prompt 里（一堆 "1. **"），干扰模型出题。
    if (isMeaningfulAnswerText(firstLine(u.answer))) byCat.get(u.categoryKey)!.push(u.answer)
  }

  // 已生成（非占位）的题直接复用；仅占位题需要 LLM 生成。
  // 场景题（scenario）是开放设计题，原样保留在保真题库、不生成选择题：
  // 解析层已不为其产出 quiz，这里再显式排除，兼容历史 Bundle / 关闭开关的情况。
  const existing: any[] = []
  const toGen: typeof bundle.bank = []
  let scenarioSkipped = 0
  for (const u of bundle.bank) {
    if (u.categoryKey === 'scenario') { scenarioSkipped += 1; continue }
    const ex = quizByUnit.get(u.unitId)
    if (ex && ex.generation?.method !== 'placeholder') existing.push(ex)
    else if (ex) toGen.push(u)
  }
  if (scenarioSkipped > 0) {
    onLog?.(`场景题 ${scenarioSkipped} 条原样保留（不生成选择题）`, { level: 'info' })
  }

  const results = new Map<string, any>()
  const errors: string[] = []
  const errorsDetail: LLMError[] = []
  // 分母只统计「已生成 + 待生成」的题，排除场景题与 skipped 单元，避免进度条永远到不了 100%
  const total = existing.length + toGen.length
  let done = existing.length

  // 当前进度快照：已生成单元用 LLM 结果，其余沿用原占位/已有题，保证预览顺序稳定
  // 注意：bank 中可能存在无对应 quiz 的单元（如被 skipped），必须 filter 掉 undefined，
  // 否则 quiz 数组混入 undefined 会在 GenerateStep 渲染时崩溃（整页空白）。
  const buildPreview = (): BundleManifest => {
    const quiz = bundle.bank
      .map((u) => {
        if (u.categoryKey === 'scenario') return null // 场景题原样保留在 bank，不进选择题集合
        const ex = quizByUnit.get(u.unitId)
        if (ex && ex.generation?.method !== 'placeholder') return ex
        const gen = results.get(u.unitId)
        if (gen) return gen
        return ex
      })
      .filter(Boolean) as BundleManifest['quiz']
    return { ...bundle, quiz }
  }

  onProgress?.(done, total)
  onPartial?.(buildPreview())

  // 并发上限优先取配置页设置，未设置 / 非法时回退默认 6
  const concurrency =
    settings.concurrency && settings.concurrency > 0 ? settings.concurrency : DEFAULT_CONCURRENCY
  await mapWithConcurrency(toGen, concurrency, async (u) => {
    // 原文答案的有效行：占位符（**）会被过滤，剩 0 行表示「没有可用答案」
    const lines = answerLinesOf(u.answer)
    // kind 会在「正确项数量不足」时降级为单选，故用 let
    let kind = pickKind(u.unitId, lines, settings.multipleRatio ?? DEFAULT_MULTIPLE_RATIO)
    const needCorrect = kind === 'multiple' ? 2 : 1

    let llmOk = true
    let llmOptions: LLMOption[] = []
    let unitReasoning = ''
    try {
      const siblings = (byCat.get(u.categoryKey) || [])
        .filter((a) => firstLine(a) !== lines[0])
        .slice(0, 8)
      const answerHint = lines.length ? u.answer : '（原文答案缺失或为占位符，请依据题干判断正确答案）'
      const user = `题干：${u.stem}\n答案原文：${answerHint}\n目标题型：${
        kind === 'multiple' ? '多选题（必须给出 2 个正确选项）' : '单选题（必须给出 1 个正确选项）'
      }\n同主题其他真题答案（仅作素材，勿照搬）：\n${siblings.map((s, idx) => `${idx + 1}. ${firstLine(s)}`).join('\n')}`
      // 节流：累计增量每 ~150ms 推一次，避免逐 token 高频 setState
      let bufC = ''
      let bufR = ''
      let lastFlush = 0
      const { content, reasoning } = await chatCompletion(
        settings,
        [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: user }
        ],
        // hy3 为推理模型，reasoning 会占用大量 token；完整选项集生成也需留足预算
        {
          maxTokens: Math.max(settings.maxTokens, 4096),
          stream: true,
          onDelta: (d) => {
            if (d.contentDelta) bufC += d.contentDelta
            if (d.reasoningDelta) bufR += d.reasoningDelta
            const now = Date.now()
            if (now - lastFlush > 150) {
              unitReasoning = bufR
              onStream?.(u.unitId, bufC, bufR)
              lastFlush = now
            }
          }
        }
      )
      unitReasoning = reasoning
      const parsed = extractJson<any>(content)
      llmOptions = parseLLMOptions(parsed)
      if (!llmOptions.length) {
        llmOk = false
        onLog?.(`单元 ${u.unitId} LLM 未返回可解析的选项集`, {
          level: 'warn',
          detail: `原始输出：${content.slice(0, 200)}`
        })
      }
    } catch (e) {
      // LLM 调用失败：记录结构化错误（类型 + 信息 + 上下文，含推理片段），本单元回退规则版
      llmOk = false
      const kindErr: LLMError['kind'] = e instanceof LLMRequestError ? e.kind : 'unknown'
      const stemPreview = firstLine(u.stem).slice(0, 80)
      const msg = (e as Error).message
      errors.push(`[${kindErr}] 单元 ${u.unitId} LLM 生成失败：${msg}（题干：${stemPreview}）`)
      errorsDetail.push({
        kind: kindErr,
        message: msg,
        context: { unitId: u.unitId, stem: stemPreview, reasoning: unitReasoning.slice(0, 600) }
      })
      onLog?.(`单元 ${u.unitId} 生成失败[${kindErr}]`, { level: 'error', detail: msg })
    }

    // —— 组装正确项 ——
    // 优先级：原文逐字（保真） > LLM 标注的 correct 项 > 题干兜底。
    const correctItems: Array<{ text: string; origin: 'source' | 'llm'; sourceRef: string | null }> = []
    const used = new Set<string>()
    if (lines.length > 0) {
      correctItems.push({ text: lines[0], origin: 'source', sourceRef: 'answer:0' })
      used.add(lines[0])
      // 多选题且原文有并列要点：第二行同样逐字保真
      if (needCorrect > 1 && lines.length > 1) {
        correctItems.push({ text: lines[1], origin: 'source', sourceRef: 'answer:1' })
        used.add(lines[1])
      }
    }
    const llmCorrect = llmOptions.filter((o) => o.correct).map((o) => o.text)
    const llmWrong = llmOptions.filter((o) => !o.correct).map((o) => o.text)
    for (const t of llmCorrect) {
      if (correctItems.length >= needCorrect) break
      if (!t || used.has(t)) continue
      used.add(t)
      correctItems.push({ text: t, origin: 'llm', sourceRef: null })
    }
    if (!correctItems.length) {
      // 兜底：原文无答案且 LLM 未标注正确项 → 用题干首句，至少保证题目可用
      const fallback = firstLine(u.stem) || u.title
      correctItems.push({ text: fallback, origin: 'llm', sourceRef: null })
      used.add(fallback)
      onLog?.(`单元 ${u.unitId} 正确项缺失，已用题干兜底`, {
        level: 'warn',
        detail: `题干：${firstLine(u.stem).slice(0, 100)}`
      })
    }
    // 正确项数量必须与题型一致：凑不够 2 个正确项的多选题降级为单选，
    // 否则会被数据校验判为 "multiple needs >=2 answerKeys" 导致整批导出失败。
    if (kind === 'multiple' && correctItems.length < 2) {
      kind = 'single'
      onLog?.(`单元 ${u.unitId} 正确项不足（${correctItems.length}/2），题型降级为单选`, {
        level: 'warn',
        detail: `题干：${firstLine(u.stem).slice(0, 100)}`
      })
    }
    const needWrong = kind === 'multiple' ? 2 : 3

    // —— 组装干扰项 ——
    const distractors: string[] = []
    for (const t of llmWrong) {
      if (distractors.length >= needWrong) break
      if (!t || used.has(t) || !isMeaningfulAnswerText(t)) continue
      used.add(t)
      distractors.push(t)
    }
    if (distractors.length < needWrong) {
      // LLM 干扰项不足 → 规则版兜底（取同分类其他真题答案）
      const extra = buildDistractors(u, byCat.get(u.categoryKey) || [], needWrong).filter(isMeaningfulAnswerText)
      for (const ex of extra) {
        if (distractors.length >= needWrong) break
        if (!ex || used.has(ex)) continue
        used.add(ex)
        distractors.push(ex)
      }
    }
    if (!distractors.length) {
      distractors.push('（该说法与正确答案不符）')
    }

    // —— 组装选项：确定性打乱，避免正确项永远固定在 A ——
    const items = [
      ...correctItems.map((c) => ({ ...c, correct: true })),
      ...distractors.map((t) => ({ text: t, origin: 'llm' as const, sourceRef: null, correct: false }))
    ]
    const shuffled = shuffleDeterministic(items, u.unitId)
    const options: any[] = []
    const answerKeys: string[] = []
    shuffled.forEach((o, idx) => {
      const key = OPTION_KEYS[idx]
      options.push({ key, text: o.text, origin: o.origin, sourceRef: o.sourceRef })
      if (o.correct) answerKeys.push(key)
    })

    const usedLLM = llmOk && llmOptions.length > 0
    const correctOriginText = correctItems
      .map((c) => (c.origin === 'source' ? '原文逐字' : 'LLM标注'))
      .join('+')
    onLog?.(
      `单元 ${u.unitId} 生成成功：题型=${kind === 'multiple' ? '多选' : '单选'}，正确项=${correctOriginText}，选项数=${options.length}`,
      {
        level: 'info',
        detail: `题干：${firstLine(u.stem).slice(0, 100)}｜正确项：${answerKeys.join(',')}`
      }
    )

    results.set(u.unitId, {
      id: u.unitId,
      unitId: u.unitId,
      topicId: u.topicId,
      categoryKey: u.categoryKey,
      kind,
      stem: u.stem,
      options,
      answerKeys,
      difficulty: u.difficulty,
      tags: u.tags,
      generation: {
        method: usedLLM ? 'llm' : 'rule-based',
        model: settings.model,
        promptVersion: 'v2',
        seed: null,
        typeReason: `题型=${kind === 'multiple' ? '多选' : '单选'}（${needCorrect} 个正确项）；正确项来源：${correctOriginText}；干扰项：${
          usedLLM ? 'LLM生成' : '规则版兜底'
        }；选项顺序已确定性打乱`,
        distractorStrategy: usedLLM ? ['LLM生成', '同源干扰'] : ['同源干扰'],
        confidence: correctItems.every((c) => c.origin === 'source') ? 'high' : 'medium'
      }
    })
    done += 1
    onProgress?.(done, total)
    onPartial?.(buildPreview())
  })

  // 按 bank 原始顺序拼装最终结果。
  // 必须跳过无对应 quiz 的 bank 单元（可能为空），否则结果混入 undefined 会在 UI 渲染时崩溃。
  // 对齐原实现：仅当“存在原 quiz”或“已生成结果”才入列。
  const finalQuiz: any[] = []
  for (const u of bundle.bank) {
    if (u.categoryKey === 'scenario') continue // 场景题原样保留在 bank，不生成/不残留占位题
    const ex = quizByUnit.get(u.unitId)
    if (ex && ex.generation?.method !== 'placeholder') {
      finalQuiz.push(ex)
      continue
    }
    const gen = results.get(u.unitId)
    if (gen) finalQuiz.push(gen)
    else if (ex) finalQuiz.push(ex)
    // 既无已生成结果、也无原 quiz（bank 单元无对应题）时跳过，不 push undefined
  }

  // 题型分布统计：确认单选 / 多选两类都有覆盖
  const kindStat = { single: 0, multiple: 0 }
  for (const q of finalQuiz) {
    if (q.kind === 'multiple') kindStat.multiple += 1
    else kindStat.single += 1
  }
  // 实际多选题占比取配置页值，未配置回退默认，用于日志回显
  const ratioPct = Math.round((settings.multipleRatio ?? DEFAULT_MULTIPLE_RATIO) * 100)
  onLog?.(
    `题型分布：单选 ${kindStat.single} 题 / 多选 ${kindStat.multiple} 题（多选目标占比 ${ratioPct}%）`,
    { level: 'info' }
  )

  return {
    bundle: { ...bundle, quiz: finalQuiz, counts: { ...bundle.counts, quiz: finalQuiz.length } },
    usedLLM: true,
    errors,
    errorsDetail
  }
}

// 生成前题型分布预览：基于题库 bank 与多选比例，预测单/多选题数（确定性、可复现，与 pickKind 同一套决策）。
// 仅作预测——多选若因模型未给出足够正确项而降级为单选，实际多选数可能略低于此值。
export interface KindDistribution {
  single: number
  multiple: number
  forcedMultiple: number // 因原文含多个并列要点而强制判为多选题（不受比例影响）
  total: number
}

export function previewKindDistribution(
  bank: { unitId: string; answer: string }[],
  multipleRatio: number = DEFAULT_MULTIPLE_RATIO
): KindDistribution {
  let single = 0
  let multiple = 0
  let forcedMultiple = 0
  for (const u of bank) {
    const lines = answerLinesOf(u.answer)
    if (lines.length >= 2) {
      multiple++
      forcedMultiple++
    } else if (hashCode(u.unitId) % 100 < multipleRatio * 100) {
      multiple++
    } else {
      single++
    }
  }
  return { single, multiple, forcedMultiple, total: bank.length }
}
