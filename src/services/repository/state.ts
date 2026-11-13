/**
 * 用户态访问层（docs/data-model.md §6）。
 *
 * 职责：UserState 的唯一读写出入口，封装本地持久化、脏数据回退与容量裁剪。
 * 上层（业务逻辑 / hooks）不得直接调用 Taro.getStorageSync / setStorageSync。
 *
 * 存储策略沿用 store/user.ts：同设备生效、try/catch 兜底、脏数据不覆盖默认值。
 */
import Taro from '@tarojs/taro'
import { QUIZ_COUNT_MAX, QUIZ_COUNT_MIN } from './bundle'
import type { PracticeConfig, UserState } from '@/types'

/** 本地持久化键（§6.1 单一存储键） */
export const USER_STATE_KEY = 'app:user-state'

/** 会话与每日卷的容量上限（§6.1） */
export const MAX_SESSIONS = 50
export const MAX_DAILY_QUIZZES = 7

/** 用户态 schemaVersion 主版本，与 Bundle 主版本对齐 */
export const USER_STATE_VERSION = '1.0.0'

/**
 * 构造默认用户态。
 * @returns 含默认配置、空收藏、空会话、空打卡的 UserState
 */
export function createDefaultUserState(): UserState {
  return {
    schemaVersion: USER_STATE_VERSION,
    config: {
      dailyQuizCount: 15,
      sessionQuizCount: 10,
      dailyFixed: true,
      updatedAt: 0
    },
    favorites: [],
    sessions: [],
    dailyQuizzes: [],
    checkin: { streakDays: 0, lastActiveDate: null, activeDates: [] }
  }
}

/**
 * 校验配置合法性（§6.2 取值范围）。
 * @param config - 待校验配置
 * @returns 合法返回 true
 */
export function isValidConfig(config: unknown): config is PracticeConfig {
  if (!config || typeof config !== 'object') return false
  const c = config as Partial<PracticeConfig>
  const inRange = (v: unknown): boolean =>
    typeof v === 'number' && Number.isInteger(v) && v >= QUIZ_COUNT_MIN && v <= QUIZ_COUNT_MAX
  return (
    inRange(c.dailyQuizCount) &&
    inRange(c.sessionQuizCount) &&
    c.dailyFixed === true &&
    typeof c.updatedAt === 'number'
  )
}

/**
 * 从未知值收窄为 UserState：仅接受合法对象，逐字段校验，脏数据回退默认。
 *
 * 版本主版本不匹配时整体重置，避免旧结构混入新字段导致下游崩溃。
 *
 * @param raw - 本地存储读出的未知值
 * @returns 可用的 UserState
 */
export function normalizeUserState(raw: unknown): UserState {
  const base = createDefaultUserState()
  if (!raw || typeof raw !== 'object') return base
  const r = raw as Partial<UserState>
  if (typeof r.schemaVersion !== 'string' || r.schemaVersion.split('.')[0] !== USER_STATE_VERSION.split('.')[0]) {
    return base
  }
  return {
    schemaVersion: r.schemaVersion,
    config: isValidConfig(r.config) ? r.config : base.config,
    favorites: Array.isArray(r.favorites) ? r.favorites.slice(0, 500) : [],
    sessions: Array.isArray(r.sessions) ? r.sessions.slice(-MAX_SESSIONS) : [],
    dailyQuizzes: Array.isArray(r.dailyQuizzes) ? r.dailyQuizzes.slice(-MAX_DAILY_QUIZZES) : [],
    checkin: {
      streakDays: typeof r.checkin?.streakDays === 'number' ? r.checkin.streakDays : 0,
      lastActiveDate: typeof r.checkin?.lastActiveDate === 'string' ? r.checkin.lastActiveDate : null,
      activeDates: Array.isArray(r.checkin?.activeDates) ? r.checkin.activeDates : []
    }
  }
}

/** 模块级缓存：避免每次 hook 渲染都读本地存储 */
let cachedState: UserState | null = null

/**
 * 读取用户态（缓存优先）。
 * @returns 已归一化的 UserState
 * @throws 无；存储异常时 warn 并返回默认值
 */
export function loadUserState(): UserState {
  if (cachedState) return cachedState
  try {
    cachedState = normalizeUserState(Taro.getStorageSync(USER_STATE_KEY))
  } catch (e) {
    // §8 日志规范：可恢复异常用 warn 级；此处回退默认值后流程继续
    // eslint-disable-next-line no-console
    console.warn('[state] load failed, fallback to default', e)
    cachedState = createDefaultUserState()
  }
  return cachedState
}

/**
 * 写入用户态（先归一化、裁剪容量，再持久化）。
 * @param next - 待写入的用户态
 * @returns 实际落盘的 UserState
 * @throws 无；存储异常时 warn，内存态仍更新，保证本次会话可用
 */
export function saveUserState(next: UserState): UserState {
  const normalized: UserState = {
    ...next,
    favorites: next.favorites.slice(0, 500),
    sessions: next.sessions.slice(-MAX_SESSIONS),
    dailyQuizzes: next.dailyQuizzes.slice(-MAX_DAILY_QUIZZES)
  }
  cachedState = normalized
  try {
    Taro.setStorageSync(USER_STATE_KEY, normalized)
  } catch (e) {
    // §8 日志规范：持久化失败不阻断本次会话，warn 后继续使用内存态
    // eslint-disable-next-line no-console
    console.warn('[state] persist failed', e)
  }
  return normalized
}

/**
 * 以补丁方式更新用户态（读-改-写原子封装）。
 * @param updater - 接收当前态、返回新态的纯函数
 * @returns 落盘后的 UserState
 */
export function updateUserState(updater: (current: UserState) => UserState): UserState {
  return saveUserState(updater(loadUserState()))
}

/**
 * 清空缓存（仅用于测试与数据源重置）。
 * @returns 无返回值
 */
export function resetUserState(): void {
  cachedState = null
}
