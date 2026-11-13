/**
 * 练习组卷与判分逻辑（docs/data-model.md §5 / §6.2）。
 *
 * 纯函数：输入索引、配置、日期/随机源，输出 DailyQuiz / PracticeSession / 判分结果。
 * 关键约定：
 * - 每日卷按「日期 + 配置快照」确定性生成，同日重复进入返回同一份（D3）；
 * - 小试牛刀每次重新随机，与每日刷题使用两个独立配置项；
 * - 判分只比较 answerKeys 集合，不读 analysis 做任何推断；
 * - 判断题仅在小试牛刀专项模式出现，不进入每日刷题池（D7）。
 */
import type {
  AnswerRecord,
  BundleIndex,
  DailyQuiz,
  Difficulty,
  PracticeConfig,
  PracticeSession,
  QuizItem,
  QuizKind,
  SessionFilters,
  SessionMode
} from '@/types'

/** 判分结果 */
export interface GradeResult {
  correct: boolean
  /** 正确答案键，用于反馈展示 */
  answerKeys: string[]
  /** 用户选择 */
  selectedKeys: string[]
}

/**
 * 简单确定性伪随机（xorshift32）：同一 seed 必得同一序列，保证每日卷可复现。
 * @param seed - 32 位整数种子
 * @returns 返回 [0,1) 浮点数的取数函数
 */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 0x100000000
  }
}

/**
 * 由日期与配置生成稳定种子（FNV-1a 变体）。
 * @param date - YYYY-MM-DD
 * @param config - 配置快照
 * @returns 32 位整数
 */
function buildSeed(date: string, config: PracticeConfig): number {
  const text = `${date}|${config.dailyQuizCount}|${config.dailyFixed}`
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/**
 * 从候选池无放回抽取 n 条（Fisher-Yates 部分洗牌，不足则取全部）。
 * @param pool - 候选题 ID
 * @param count - 目标条数
 * @param random - 随机源
 * @returns 抽中的 ID 数组
 */
function sampleIds(pool: string[], count: number, random: () => number): string[] {
  const arr = pool.slice()
  const n = Math.min(count, arr.length)
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(random() * (arr.length - i))
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
  return arr.slice(0, n)
}

/**
 * 取每日刷题候选池：仅单选/多选，排除判断题（D7）。
 * @param index - Bundle 索引
 * @returns 候选 QuizItem 数组
 */
export function getDailyPool(index: BundleIndex): QuizItem[] {
  return index.bundle.quiz.filter((q) => q.kind === 'single' || q.kind === 'multiple')
}

/**
 * 生成当日练习卷；当日已存在且配置未变则直接复用（D3 可复现）。
 *
 * @param index - Bundle 索引
 * @param config - 当前全局配置
 * @param date - YYYY-MM-DD
 * @param existing - 用户态已缓存的每日卷列表
 * @returns 新建或复用的 DailyQuiz
 */
export function buildDailyQuiz(
  index: BundleIndex,
  config: PracticeConfig,
  date: string,
  existing: DailyQuiz[] = []
): DailyQuiz {
  const cached = existing.find((d) => d.date === date)
  if (
    cached &&
    cached.configSnapshot.dailyQuizCount === config.dailyQuizCount &&
    cached.quizIds.length > 0
  ) {
    return cached
  }
  const pool = getDailyPool(index).map((q) => q.id)
  const random = seededRandom(buildSeed(date, config))
  return {
    date,
    quizIds: sampleIds(pool, config.dailyQuizCount, random),
    configSnapshot: { ...config },
    createdAt: Date.now()
  }
}

/** 组卷过滤条件（供 UI 传入） */
export interface SessionOptions {
  categoryKey?: SessionFilters['categoryKey']
  topicId?: string
  difficulty?: Difficulty
  kind?: QuizKind
}

/**
 * 构建小试牛刀即时练习会话。
 *
 * @param index - Bundle 索引
 * @param config - 全局配置（仅取 sessionQuizCount）
 * @param mode - 练习模式：专项模式会按题型过滤；wrong 模式从错题池取
 * @param options - 分类/主题/难度/题型过滤
 * @param wrongIds - 模式为 wrong 时的错题 ID 池
 * @param random - 随机源，默认 Math.random（每次不同）
 * @param now - 时间戳注入，便于测试
 * @returns 新会话
 */
export function buildSession(
  index: BundleIndex,
  config: PracticeConfig,
  mode: SessionMode,
  options: SessionOptions = {},
  wrongIds: string[] = [],
  random: () => number = Math.random,
  now: number = Date.now()
): PracticeSession {
  const kindFilter: QuizKind | undefined = mode === 'single' || mode === 'multiple' || mode === 'judge' ? mode : options.kind
  let pool = index.bundle.quiz.filter((q) => {
    if (kindFilter && q.kind !== kindFilter) return false
    if (options.categoryKey && q.categoryKey !== options.categoryKey) return false
    if (options.topicId && q.topicId !== options.topicId) return false
    if (options.difficulty && q.difficulty !== options.difficulty) return false
    return true
  })
  if (mode === 'wrong') {
    const wrongSet = new Set(wrongIds)
    pool = pool.filter((q) => wrongSet.has(q.id))
  }
  const filters: SessionFilters = {
    count: config.sessionQuizCount,
    ...(options.categoryKey ? { categoryKey: options.categoryKey } : {}),
    ...(options.topicId ? { topicId: options.topicId } : {}),
    ...(options.difficulty ? { difficulty: options.difficulty } : {}),
    ...(kindFilter ? { kind: kindFilter } : {})
  }
  return {
    sessionId: `session-${now}-${Math.floor(random() * 1e6)}`,
    mode,
    filters,
    quizIds: sampleIds(pool.map((q) => q.id), config.sessionQuizCount, random),
    currentIndex: 0,
    answers: [],
    startedAt: now
  }
}

/**
 * 单题判分：把选择集合与标准答案集合做无序比较。
 *
 * @param quiz - 题目
 * @param selectedKeys - 用户选项键
 * @returns 判分结果；多选题少选/多选均判错
 */
export function gradeAnswer(quiz: QuizItem, selectedKeys: string[]): GradeResult {
  const selected = [...new Set(selectedKeys)].sort()
  const expected = [...quiz.answerKeys].sort()
  const correct =
    selected.length === expected.length && selected.every((key, i) => key === expected[i])
  return { correct, answerKeys: expected, selectedKeys: selected }
}

/**
 * 生成一条作答记录。
 * @param quiz - 题目
 * @param selectedKeys - 用户选项
 * @param now - 时间戳注入
 * @returns AnswerRecord
 */
export function createAnswerRecord(
  quiz: QuizItem,
  selectedKeys: string[],
  now: number = Date.now()
): AnswerRecord {
  const grade = gradeAnswer(quiz, selectedKeys)
  return {
    quizId: quiz.id,
    selectedKeys: grade.selectedKeys,
    correct: grade.correct,
    answeredAt: now
  }
}

/**
 * 计算一次会话的得分（0–100）。
 * @param session - 会话
 * @returns 正确率百分数，四舍五入；无作答返回 0
 */
export function getSessionScore(session: PracticeSession): number {
  if (session.answers.length === 0) return 0
  const correct = session.answers.filter((a) => a.correct).length
  return Math.round((correct / session.answers.length) * 100)
}
