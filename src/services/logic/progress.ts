/**
 * 进度与首页聚合逻辑（docs/data-model.md §7 派生视图）。
 *
 * 纯函数：把 BundleIndex + UserState 归算出首页 v1.2 所需全部数据，
 * 不持久化、不产生副作用；派生视图变更不影响已冻结的数据结构。
 */
import { getBankOverview } from './catalog'
import type {
  BundleIndex,
  CategoryKey,
  HomeDashboard,
  HomeOverviewStats,
  MasteryStat,
  PracticeRecordView,
  UserState,
  WrongItemView
} from '@/types'

/** 参与掌握度计算的一级分类顺序 */
const ALL_KEYS: readonly CategoryKey[] = ['frontend', 'backend', 'ai', 'scenario']

/**
 * 按一级分类计算掌握度：以该分类下选择题为分母、历史答对过的题目为分子。
 * @param index - Bundle 索引
 * @param state - 用户态
 * @returns 4 个分类的掌握度，percent ∈ [0,100]
 */
export function computeMastery(index: BundleIndex, state: UserState): MasteryStat[] {
  const answeredCorrect = new Set<string>()
  for (const session of state.sessions) {
    for (const answer of session.answers) {
      if (answer.correct) answeredCorrect.add(answer.quizId)
    }
  }
  return ALL_KEYS.map((categoryKey) => {
    const total = (index.quizByCategoryKey.get(categoryKey) ?? []).length
    const mastered = (index.quizByCategoryKey.get(categoryKey) ?? []).filter((q) =>
      answeredCorrect.has(q.id)
    ).length
    return {
      categoryKey,
      total,
      mastered,
      percent: total === 0 ? 0 : Math.round((mastered / total) * 100)
    }
  })
}

/**
 * 最近练习记录（最多 2 条），供首页「最近练习记录」双卡。
 * @param state - 用户态
 * @param limit - 返回条数，默认 2，≥1
 * @returns 含标题、分数、格式化时间的记录数组
 */
export function getRecentRecords(state: UserState, limit = 2): PracticeRecordView[] {
  return state.sessions
    .slice()
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, Math.max(1, limit))
    .map((session) => {
      const correct = session.answers.filter((a) => a.correct).length
      const score = session.answers.length === 0
        ? 0
        : Math.round((correct / session.answers.length) * 100)
      const date = new Date(session.startedAt)
      const hh = String(date.getHours()).padStart(2, '0')
      const mm = String(date.getMinutes()).padStart(2, '0')
      return {
        sessionId: session.sessionId,
        title: session.mode === 'wrong' ? '错题重练' : '综合练习',
        score,
        time: `${hh}:${mm}`
      }
    })
}

/**
 * 待复习错题聚合：按错误次数降序，供首页「待复习」紧凑卡。
 * @param index - Bundle 索引
 * @param state - 用户态
 * @param limit - 返回条数，默认 5
 * @returns 错题视图数组
 */
export function getWrongItems(index: BundleIndex, state: UserState, limit = 5): WrongItemView[] {
  const counts = new Map<string, number>()
  for (const session of state.sessions) {
    for (const answer of session.answers) {
      if (!answer.correct) counts.set(answer.quizId, (counts.get(answer.quizId) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(1, limit))
    .map(([quizId, wrongCount]) => ({
      quizId,
      stem: index.quizByUnitId.get(quizId)?.stem ?? '',
      wrongCount
    }))
}

/**
 * 统计待复习题目总数（去重）。
 * @param state - 用户态
 * @returns 去重后的错题数
 */
export function getDueCount(state: UserState): number {
  const ids = new Set<string>()
  for (const session of state.sessions) {
    for (const answer of session.answers) {
      if (!answer.correct) ids.add(answer.quizId)
    }
  }
  return ids.size
}

/**
 * 取「今日精读」条目：优先取当日每日卷首题对应的保真条目，回退为首条保真题。
 * @param index - Bundle 索引
 * @param state - 用户态
 * @param date - YYYY-MM-DD，可为空（无每日卷时回退）
 * @returns 保真条目或 null（空题库）
 */
export function getTodayRead(index: BundleIndex, state: UserState, date?: string) {
  const daily = date ? state.dailyQuizzes.find((d) => d.date === date) : undefined
  const firstId = daily?.quizIds[0]
  if (firstId) {
    const quiz = index.quizByUnitId.get(firstId)
    if (quiz) return index.bankByUnitId.get(quiz.unitId) ?? null
  }
  return index.bundle.bank[0] ?? null
}

/**
 * 连续打卡更新：同一天不重复计数，跨连续日 +1，断档重置为 1。
 * @param checkin - 当前打卡态
 * @param date - 本次活跃日 YYYY-MM-DD
 * @returns 新的打卡态（不改入参）
 */
export function updateCheckin(
  checkin: UserState['checkin'],
  date: string
): UserState['checkin'] {
  if (checkin.lastActiveDate === date) return { ...checkin }
  const last = checkin.lastActiveDate
  let streakDays = 1
  if (last) {
    const diff = (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${last}T00:00:00Z`)) / 86400000
    if (diff === 1) streakDays = checkin.streakDays + 1
  }
  return {
    streakDays,
    lastActiveDate: date,
    activeDates: checkin.activeDates.includes(date)
      ? [...checkin.activeDates]
      : [...checkin.activeDates, date]
  }
}

/**
 * 首页概览数值聚合（docs/data-model.md §7.1）。
 *
 * 今日进度取当日 `daily-{date}` 会话的作答数（由 useDailyQuiz 写入），
 * 与 config.dailyQuizCount 对比；累计与正确率取全部会话。
 *
 * @param index - Bundle 索引
 * @param state - 用户态
 * @param date - 当日 YYYY-MM-DD
 * @returns 概览派生数值
 */
export function computeOverviewStats(
  index: BundleIndex,
  state: UserState,
  date: string
): HomeOverviewStats {
  const todayTotal = state.config.dailyQuizCount
  const dailySession = state.sessions.find((s) => s.sessionId === `daily-${date}`)
  const todayDone = Math.min(todayTotal, dailySession?.answers.length ?? 0)
  const allAnswers = state.sessions.flatMap((s) => s.answers)
  const correct = allAnswers.filter((a) => a.correct).length
  return {
    todayDone,
    todayTotal,
    todayPercent: todayTotal === 0 ? 0 : Math.round((todayDone / todayTotal) * 100),
    streakDays: Math.max(0, state.checkin.streakDays),
    totalAnswered: allAnswers.length,
    accuracy: allAnswers.length === 0 ? 0 : Math.round((correct / allAnswers.length) * 100),
    weekTopics: getBankOverview(index).totalTopics
  }
}

/**
 * 首页 v1.2 聚合：一次算出备考概览 / 今日精读 / 方向掌握度 / 最近记录 / 待复习。
 * @param index - Bundle 索引
 * @param state - 用户态
 * @param date - 当日 YYYY-MM-DD
 * @returns HomeDashboard，页面无需自行拼接
 */
export function buildHomeDashboard(
  index: BundleIndex,
  state: UserState,
  date: string
): HomeDashboard {
  return {
    overview: getBankOverview(index),
    todayRead: getTodayRead(index, state, date),
    mastery: computeMastery(index, state),
    recentRecords: getRecentRecords(state),
    wrongItems: getWrongItems(index, state),
    dueCount: getDueCount(state),
    stats: computeOverviewStats(index, state, date)
  }
}
