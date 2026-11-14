/**
 * 功能对接层：把「存储访问层 + 业务逻辑层」接到 React Hooks。
 *
 * 分层约定（docs/tech-buddy-plan.md §3.1 / §3.4）：
 * - 服务端/只读数据走 TanStack Query（useQuery），不进 Zustand；
 * - 用户态（可写）走模块级共享外部存储 + repository/state.ts 持久化，
 *   所有 hook 实例订阅同一份状态，避免同页多 hook 各持副本导致数值不一致；
 * - 页面只调用本文件的 hook，不直接 import repository / logic / mock。
 *
 * 所有 hook 均基于 docs/data-model.md 的实体，不引入页面私有字段。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  loadBundle,
  replaceBundle,
  loadUserState,
  saveUserState,
  resetUserState
} from '@/services/repository'
import { fetchPublishedBundle } from '@/services/admin.api'
import {
  buildCategoryTree,
  buildDailyQuiz,
  buildHomeDashboard,
  buildSession,
  createAnswerRecord,
  getBankOverview,
  getSessionScore,
  isBankUnitReadonly,
  queryBankUnits,
  updateCheckin
} from '@/services/logic'
import type { BankQuery, CategoryTreeNode, GradeResult, SessionOptions } from '@/services/logic'
import type {
  DailyQuiz,
  HomeDashboard,
  PracticeConfig,
  PracticeSession,
  QuizItem,
  SessionMode,
  UserState
} from '@/types'

export type { BankQuery, CategoryTreeNode, GradeResult, SessionOptions }
/** 场景题只读判断：页面层据此决定是否展示「去练习」入口、是否纳入统计 */
export { isBankUnitReadonly }

/**
 * 取得当日日期键（YYYY-MM-DD，本地时区）。
 * 导出供页面复用，保证「今日进度」与「每日卷」使用同一个日期键。
 * @returns 日期字符串
 */
export function getTodayKey(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/**
 * Bundle 只读数据源（全局单例，TanStack Query 缓存）。
 *
 * 新方案（云端数据集）：优先从云端拉取最新**已发布**的整包 bundle，
 * 经 replaceBundle 复核契约并重建索引；
 * 旧方案兼容：云端无数据集 / 网络或鉴权异常时，回退到本地样本 BUNDLE_SAMPLE，
 * 保证离线、未配置云端或开发期仍可端到端跑通。
 *
 * @returns query 结果，data 为 BundleIndex
 */
export function useBundleIndex() {
  return useQuery({
    queryKey: ['bundle-index'],
    queryFn: async () => {
      try {
        const bundle = await fetchPublishedBundle()
        if (bundle) {
          try {
            return replaceBundle(bundle)
          } catch (e) {
            console.warn('[bundle] 云端数据集未通过契约校验，回退本地样本', e)
          }
        }
      } catch (e) {
        console.warn('[bundle] 云端数据集读取失败，回退本地样本', e)
      }
      return loadBundle()
    },
    staleTime: Infinity
  })
}

/** 模块级共享用户态：所有 useUserState 实例读写同一份，避免同页数值不一致 */
let sharedUserState: UserState | null = null
const userStateListeners = new Set<(next: UserState) => void>()

/**
 * 惰性取得共享用户态（首次从本地存储加载并归一）。
 * @returns 当前 UserState
 */
function getSharedUserState(): UserState {
  if (!sharedUserState) sharedUserState = loadUserState()
  return sharedUserState
}

/**
 * 更新共享用户态：持久化 → 更新内存 → 广播给所有订阅者。
 * @param updater - 接收当前态、返回新态的纯函数
 * @returns 落盘后的 UserState；updater 返回同一引用时直接返回，避免无效广播
 */
function setSharedUserState(updater: (current: UserState) => UserState): UserState {
  const current = getSharedUserState()
  const next = updater(current)
  if (next === current) return current
  sharedUserState = saveUserState(next)
  for (const listener of userStateListeners) listener(sharedUserState)
  return sharedUserState
}

/**
 * 用户态读写（本地持久化，非服务端数据，故不用 useQuery）。
 * 订阅共享存储，任一 hook 写入后同页其他 hook 立即同步。
 * @returns `{ state, setState }`，setState 接收纯函数 updater
 */
export function useUserState() {
  const [state, setStateInternal] = useState<UserState>(getSharedUserState)

  useEffect(() => {
    const listener = (next: UserState) => setStateInternal(next)
    userStateListeners.add(listener)
    // 对齐一次：其他页面可能在订阅前已写入
    setStateInternal(getSharedUserState())
    return () => {
      userStateListeners.delete(listener)
    }
  }, [])

  const setState = useCallback((updater: (current: UserState) => UserState) => {
    setSharedUserState(updater)
  }, [])

  return { state, setState }
}

/**
 * 清空共享用户态缓存（数据源重置 / 测试用）。
 * @returns 无返回值
 */
export function resetSharedUserState(): void {
  sharedUserState = null
  resetUserState()
}

/**
 * 管理台练习配置：两个独立条数的读写（§6.2，D6）。
 * @returns `{ config, updateConfig }`
 */
export function usePracticeConfig() {
  const { state, setState } = useUserState()
  const updateConfig = useCallback(
    (patch: Partial<Pick<PracticeConfig, 'dailyQuizCount' | 'sessionQuizCount'>>) => {
      setState((current) => ({
        ...current,
        config: { ...current.config, ...patch, updatedAt: Date.now() }
      }))
    },
    [setState]
  )
  return { config: state.config, updateConfig }
}

/**
 * 分类树 + 题库概览（题库页、首页、小试牛刀共用）。
 * @returns `{ tree, overview, isLoading, error }`
 */
export function useCatalog() {
  const { data, isLoading, error } = useBundleIndex()
  const tree = useMemo<CategoryTreeNode[]>(() => (data ? buildCategoryTree(data) : []), [data])
  const overview = useMemo(
    () => (data ? getBankOverview(data) : null),
    [data]
  )
  return { tree, overview, isLoading, error }
}

/**
 * 题库检索（列表页）；筛选条件变化自动重算。
 * @param query - 分类/主题/难度/关键词
 * @returns 条目数组与加载态
 */
export function useBankUnits(query: BankQuery = {}) {
  const { data, isLoading } = useBundleIndex()
  const key = `${query.categoryKey ?? ''}|${query.topicId ?? ''}|${query.difficulty ?? ''}|${query.keyword ?? ''}`
  const units = useMemo(
    () => (data ? queryBankUnits(data, query) : []),
    // key 覆盖 query 全部字段，避免每次渲染产生新对象触发重复计算
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, key]
  )
  return { units, isLoading }
}

/**
 * 首页 v1.2 聚合数据（备考概览 / 今日精读 / 方向掌握度 / 最近记录 / 待复习）。
 * @returns HomeDashboard 或 null
 */
export function useHomeDashboard(): { dashboard: HomeDashboard | null; isLoading: boolean } {
  const { data, isLoading } = useBundleIndex()
  const { state } = useUserState()
  const dashboard = useMemo(
    () => (data ? buildHomeDashboard(data, state, getTodayKey()) : null),
    [data, state]
  )
  return { dashboard, isLoading }
}

/**
 * 每日刷题：当日固定题集（D3）+ 当前题与判分。
 * @returns 每日卷、当前题、提交答案、是否完成
 */
export function useDailyQuiz() {
  const { data } = useBundleIndex()
  const { state, setState } = useUserState()
  const date = getTodayKey()

  // 纯计算：已有且配置未变则复用，否则新建（不在 render 期写状态）
  const daily = useMemo<DailyQuiz | null>(() => {
    if (!data) return null
    const found = state.dailyQuizzes.find((d) => d.date === date)
    if (found && found.configSnapshot.dailyQuizCount === state.config.dailyQuizCount) return found
    return buildDailyQuiz(data, state.config, date, state.dailyQuizzes)
  }, [data, date, state.dailyQuizzes, state.config])

  // 副作用：把新生成的每日卷落盘，保证同日再次进入可复现（D3）
  useEffect(() => {
    if (!daily) return
    setState((current) => {
      const hit = current.dailyQuizzes.find((d) => d.date === date)
      if (hit && hit.configSnapshot.dailyQuizCount === daily.configSnapshot.dailyQuizCount) return current
      return {
        ...current,
        dailyQuizzes: [
          ...current.dailyQuizzes.filter((d) => d.date !== date),
          daily
        ].slice(-7)
      }
    })
  }, [daily, date, setState])

  const [cursor, setCursor] = useState(0)
  const currentQuiz = useMemo<QuizItem | null>(() => {
    if (!data || !daily) return null
    const quizId = daily.quizIds[cursor]
    return quizId ? data.quizByUnitId.get(quizId) ?? null : null
  }, [data, daily, cursor])

  const submit = useCallback(
    (selectedKeys: string[]): GradeResult | null => {
      if (!currentQuiz || !data) return null
      const record = createAnswerRecord(currentQuiz, selectedKeys)
      // 同一天的每日刷题复用同一会话记录，避免每题落盘一份快照
      const sessionId = `daily-${date}`
      setState((current) => {
        const existing = current.sessions.find((s) => s.sessionId === sessionId)
        const sessions = existing
          ? current.sessions.map((s) =>
              s.sessionId === sessionId
                ? { ...s, currentIndex: cursor, answers: [...s.answers, record] }
                : s
            )
          : [
              ...current.sessions,
              {
                sessionId,
                mode: 'free' as const,
                filters: { count: current.config.dailyQuizCount },
                quizIds: daily?.quizIds ?? [],
                currentIndex: cursor,
                answers: [record],
                startedAt: Date.now()
              }
            ]
        return {
          ...current,
          checkin: updateCheckin(current.checkin, date),
          sessions: sessions.slice(-50)
        }
      })
      return {
        correct: record.correct,
        answerKeys: [...currentQuiz.answerKeys].sort(),
        selectedKeys
      }
    },
    [currentQuiz, data, setState, date, cursor, daily]
  )

  const next = useCallback(() => setCursor((c) => c + 1), [])
  const isFinished = Boolean(daily && cursor >= daily.quizIds.length)

  return { daily, cursor, currentQuiz, submit, next, isFinished }
}

/**
 * 小试牛刀：即时练习会话（每次重新随机）。
 * @returns `{ session, start, currentQuiz, submit, score }`
 */
export function usePracticeSession() {
  const { data } = useBundleIndex()
  const { state, setState } = useUserState()
  const [session, setSession] = useState<PracticeSession | null>(null)

  const start = useCallback(
    (mode: SessionMode, options: SessionOptions = {}) => {
      if (!data) return
      const wrongIds = state.sessions.flatMap((s) =>
        s.answers.filter((a) => !a.correct).map((a) => a.quizId)
      )
      const built = buildSession(data, state.config, mode, options, wrongIds)
      setSession(built)
    },
    [data, state.config, state.sessions]
  )

  const currentQuiz = useMemo<QuizItem | null>(() => {
    if (!data || !session) return null
    const quizId = session.quizIds[session.currentIndex]
    return quizId ? data.quizByUnitId.get(quizId) ?? null : null
  }, [data, session])

  const submit = useCallback(
    (selectedKeys: string[]): GradeResult | null => {
      if (!currentQuiz || !session) return null
      const record = createAnswerRecord(currentQuiz, selectedKeys)
      const nextSession: PracticeSession = {
        ...session,
        currentIndex: session.currentIndex + 1,
        answers: [...session.answers, record]
      }
      setSession(nextSession)
      // 同一会话按 sessionId 覆盖，避免每题产生一条重复记录
      setState((current) => {
        const exists = current.sessions.some((s) => s.sessionId === nextSession.sessionId)
        const sessions = exists
          ? current.sessions.map((s) => (s.sessionId === nextSession.sessionId ? nextSession : s))
          : [...current.sessions, nextSession]
        return {
          ...current,
          checkin: updateCheckin(current.checkin, getTodayKey()),
          sessions: sessions.slice(-50)
        }
      })
      return {
        correct: record.correct,
        answerKeys: [...currentQuiz.answerKeys].sort(),
        selectedKeys
      }
    },
    [currentQuiz, session, setState]
  )

  return { session, start, currentQuiz, submit, score: session ? getSessionScore(session) : 0 }
}

/**
 * 收藏（多态：quiz / bank）。
 * @returns `{ favorites, toggle, isFavorited }`
 */
export function useFavorites() {
  const { state, setState } = useUserState()
  const toggle = useCallback(
    (targetType: 'quiz' | 'bank', targetId: string, topicId?: string) => {
      setState((current) => {
        const exists = current.favorites.some(
          (f) => f.targetType === targetType && f.targetId === targetId
        )
        return {
          ...current,
          favorites: exists
            ? current.favorites.filter(
                (f) => !(f.targetType === targetType && f.targetId === targetId)
              )
            : [...current.favorites, { targetType, targetId, topicId, createdAt: Date.now() }]
        }
      })
    },
    [setState]
  )
  const isFavorited = useCallback(
    (targetType: 'quiz' | 'bank', targetId: string) =>
      state.favorites.some((f) => f.targetType === targetType && f.targetId === targetId),
    [state.favorites]
  )
  return { favorites: state.favorites, toggle, isFavorited }
}

/** 媒体解析：assetId → 可访问路径（端上禁用外链） */
export function useMedia() {
  const { data } = useBundleIndex()
  const resolve = useCallback(
    (assetId: string, variant?: '2x' | '3x'): string => {
      if (!data) return ''
      const asset = data.mediaByAssetId.get(assetId)
      if (!asset) return ''
      const picked = variant ? asset.variants?.[variant] : undefined
      return `${data.bundle.mediaBase}${picked?.path ?? asset.path}`
    },
    [data]
  )
  return { resolve }
}
