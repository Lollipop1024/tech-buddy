// 跨端共享 L1 题生成（规则版，Skill 形态 C 执行器）。单一源码：scripts / apps/admin-tool 共用。
// 去除 CLI / fs；保留纯函数：规则版题生成 + 自检。规则版为离线兜底，LLM 版见 apps/admin-tool/src/llm/generateQuiz.ts。
const OPTION_KEYS = 'ABCDEFGH'

function firstLine(text: string): string {
  return String(text || '').split('\n')[0].trim()
}

// 判断一段文本是否是「有意义的答案」：
// 源文档常见占位符（如 "**"、"---"）与空答案并非有效答案，不能作为正确项。
export function isMeaningfulAnswerText(text: string): boolean {
  const s = String(text || '').trim()
  if (!s) return false
  // 纯符号占位符：**、___、---、###、……
  if (/^[*_#\-~·、,，。.\s]+$/.test(s)) return false
  // 无意义占位词
  if (/^(无|暂无|无答案|待补充|略|同上|见上|空|null|n\/a)$/i.test(s)) return false
  return s.length >= 2
}

// 解析原文答案的有效行（多行答案常是多个并列要点 → 天然适合多选题）。
// 去掉行首的列表符号与编号，使正确项文本仍是原文子串（满足逐字引用校验）。
export function answerLinesOf(answer: string): string[] {
  return String(answer || '')
    .split('\n')
    .map((l) => l.replace(/^\s*[-*•]\s*/, '').replace(/^\s*\d+[.、)]\s*/, '').trim())
    .filter(isMeaningfulAnswerText)
}

// 稳定字符串哈希：用于确定性地决定题型与选项顺序（同输入必得同结果，可复现）
export function hashCode(s: string): number {
  let h = 0
  const str = String(s || '')
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0
  return Math.abs(h)
}

// 确定性洗牌：避免正确项永远固定在 A，同时保证同 seed 结果可复现
export function shuffleDeterministic<T>(arr: T[], seedStr: string): T[] {
  const out = arr.slice()
  let seed = hashCode(seedStr) || 1
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const tmp = out[i]
    out[i] = out[j]
    out[j] = tmp
  }
  return out
}

export function buildDistractors(unit: any, siblingAnswers: string[], count: number): string[] {
  const correct = firstLine(unit.answer)
  const seen = new Set([correct])
  const out: string[] = []
  for (const a of siblingAnswers) {
    const t = firstLine(a)
    if (!t || seen.has(t)) continue
    seen.add(t)
    out.push(t)
    if (out.length >= count) break
  }
  const fallbacks = ['（本题需结合上下文辨析）', '（以上描述均不准确）', '（该说法与原文表述相反）']
  let i = 0
  while (out.length < count && i < fallbacks.length) {
    if (!seen.has(fallbacks[i])) out.push(fallbacks[i])
    i += 1
  }
  return out
}

export function enhanceQuizForUnit(unit: any, siblingAnswers: string[]) {
  // 原文答案有效（逐字保真）；否则（占位符如 "**"、缺失）改用题干首句兜底，
  // 且 origin 标记为 llm —— 因为它并非逐字引自原文答案，标注为 source 会被逐字校验判错。
  const lines = answerLinesOf(unit.answer)
  const hasRealAnswer = lines.length > 0
  const correctText = hasRealAnswer ? lines[0] : firstLine(unit.stem) || unit.title
  // 过滤占位符文本，避免 "**" 之类被当作干扰项
  const distractors = buildDistractors(unit, siblingAnswers, 3).filter(isMeaningfulAnswerText)
  const items = [
    {
      text: correctText,
      origin: (hasRealAnswer ? 'source' : 'llm') as 'source' | 'llm',
      sourceRef: hasRealAnswer ? 'answer:0' : null,
      correct: true
    },
    ...distractors.map((text) => ({
      text,
      origin: 'llm' as const,
      sourceRef: null,
      correct: false
    }))
  ]
  // 确定性打乱：正确项不再永远落在 A
  const shuffled = shuffleDeterministic(items, String(unit.unitId || ''))
  const options: any[] = []
  const answerKeys: string[] = []
  shuffled.forEach((o, idx) => {
    const key = OPTION_KEYS[idx]
    options.push({ key, text: o.text, origin: o.origin, sourceRef: o.sourceRef })
    if (o.correct) answerKeys.push(key)
  })
  return {
    id: unit.unitId,
    unitId: unit.unitId,
    topicId: unit.topicId,
    categoryKey: unit.categoryKey,
    kind: 'single' as const,
    stem: unit.stem,
    options,
    answerKeys,
    difficulty: unit.difficulty,
    tags: unit.tags,
    generation: {
      method: 'rule-based' as const,
      model: 'builtin:rule-based',
      promptVersion: 'v2',
      seed: null,
      typeReason: `规则版兜底：正确项${hasRealAnswer ? '直引原文答案首句（origin=source）' : '原文答案缺失/为占位符，改用题干首句（origin=llm）'}；干扰项取自同分类其他真题答案`,
      distractorStrategy: ['同源干扰'],
      confidence: (hasRealAnswer ? 'medium' : 'low') as 'medium' | 'low'
    }
  }
}

export function enhanceBundleQuizzes(bundle: any) {
  const byCat = new Map<string, string[]>()
  for (const u of bundle.bank) {
    if (!byCat.has(u.categoryKey)) byCat.set(u.categoryKey, [])
    if (firstLine(u.answer)) byCat.get(u.categoryKey)!.push(u.answer)
  }
  const quizByUnit = new Map<string, any>(bundle.quiz.map((q: any) => [q.unitId, q]))
  const newQuiz: any[] = []
  let enhanced = 0
  for (const u of bundle.bank) {
    const existing = quizByUnit.get(u.unitId)
    if (!existing) continue
    if (existing.generation && existing.generation.method === 'placeholder') {
      newQuiz.push(enhanceQuizForUnit(u, byCat.get(u.categoryKey) || []))
      enhanced += 1
    } else {
      newQuiz.push(existing)
    }
  }
  return {
    ...bundle,
    quiz: newQuiz,
    counts: { ...bundle.counts, quiz: newQuiz.length }
  }
}

export function selfCheck(bundle: any): string[] {
  const errors: string[] = []
  for (const q of bundle.quiz) {
    if (!q.generation || q.generation.method === 'placeholder') {
      errors.push(`quiz ${q.id} 仍为占位题`)
    }
    const correct = q.options.find((o: any) => o.key === q.answerKeys[0])
    const correctText = correct ? correct.text : ''
    const texts = new Set<string>()
    for (const o of q.options) {
      if (texts.has(o.text)) errors.push(`quiz ${q.id} 选项文本重复：${o.text}`)
      texts.add(o.text)
      if (o.key !== q.answerKeys[0] && o.text === correctText) {
        errors.push(`quiz ${q.id} 干扰项与正确项同义`)
      }
    }
    if (q.options.length < 2) errors.push(`quiz ${q.id} 选项不足 2 个`)
  }
  return errors
}
