/**
 * 每日问候服务：统一「本地池 / 公开 API」两种数据源与当天缓存。
 *
 * 缓存策略：当天命中直接返回；remote 失败时回退本地池并写入当天缓存（负缓存），
 * 保证同一台设备一天最多只尝试一次外部请求，避免每次冷启动都打 API。
 * 云函数代理外部请求，前端不直连第三方域名，因此无需配置 request 合法域名。
 */
import Taro from '@tarojs/taro'
import {
  GREETING_CLOUD_ACTION,
  GREETING_SOURCE,
  GREETING_STORAGE_KEY
} from '@/config/greeting'
import { DAILY_GREETINGS } from '@/mock/daily-greetings'
import { localDateKey } from '@/utils/reading-calendar'
import { callCloud } from './cloud'

/** 端上展示的问候语；text 已包含时段称呼 */
export interface Greeting {
  /** 本地日期键，YYYY-MM-DD */
  date: string
  /** 完整文案，如「早上好，今天也来积累一点」 */
  text: string
  /** 实际生效的数据源，便于调试与展示来源 */
  from: 'local' | 'remote'
}

/**
 * 缓存结构：只存当天的语句本身，不存时段称呼。
 * 称呼按时段变化，若连同称呼一起缓存，凌晨打开后同一天都会显示「夜深了」。
 */
interface GreetingCache {
  date: string
  phrase: string
  from: 'local' | 'remote'
  fetchedAt: number
  /** 文案版本号；语句池措辞更新时递增，旧缓存自然失效 */
  copyVersion: number
}

/** 问候语文案版本：语句池措辞调整时 +1，避免当天旧文案继续命中缓存 */
const GREETING_COPY_VERSION = 2

/** 远端返回体：仅接受非空文本，其他字段一律忽略 */
interface RemoteGreeting {
  text: string
}

/**
 * 按本地小时给出时段称呼。
 * @param hour - 0~23 的本地小时
 * @returns 中文称呼
 */
export function salutationForHour(hour: number): string {
  if (hour < 6) return '夜深了'
  if (hour < 11) return '早安'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

/**
 * 展示文案：称呼取当前时刻，语句取当天缓存，两者解耦。
 * @param now - 基准时间
 * @param phrase - 当天语句（不含称呼）
 */
function composeText(now: number, phrase: string): string {
  return `${salutationForHour(new Date(now).getHours())}，${phrase}`
}

/**
 * 问候语的刷新键：日期 + 时段称呼。
 * Hook 用它判断是否需要重新取，确保跨时段（如 6 点、11 点、18 点）后称呼即时更新。
 */
export function greetingSlot(now: number = Date.now()): string {
  return `${localDateKey(now)}|${salutationForHour(new Date(now).getHours())}`
}

/**
 * 按日期键稳定选句：同一天多次打开结果一致，纯函数便于测试。
 * 采用 FNV-1a 简化哈希，避免引入额外依赖。
 * @param dateKey - YYYY-MM-DD 本地日期键
 * @returns 语句池中的一句
 */
function pickLocalGreeting(dateKey: string): string {
  let hash = 2166136261
  for (let index = 0; index < dateKey.length; index += 1) {
    hash ^= dateKey.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  const offset = Math.abs(hash) % DAILY_GREETINGS.length
  return DAILY_GREETINGS[offset]
}

/** 读取并校验缓存；坏数据按未命中处理，不阻断渲染 */
function readCache(): GreetingCache | null {
  try {
    const raw = Taro.getStorageSync(GREETING_STORAGE_KEY) as unknown
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
    const value = raw as Record<string, unknown>
    if (
      typeof value.date !== 'string' ||
      typeof value.phrase !== 'string' ||
      value.phrase.length === 0 ||
      (value.from !== 'local' && value.from !== 'remote') ||
      typeof value.fetchedAt !== 'number' ||
      value.copyVersion !== GREETING_COPY_VERSION
    ) return null
    return {
      date: value.date,
      phrase: value.phrase,
      from: value.from,
      fetchedAt: value.fetchedAt,
      copyVersion: value.copyVersion
    }
  } catch {
    return null
  }
}

/** 写入当天缓存；存储失败只告警，问候语仍可正常展示 */
function writeCache(cache: GreetingCache): void {
  try {
    Taro.setStorageSync(GREETING_STORAGE_KEY, cache)
  } catch (error) {
    console.warn('[greeting] 缓存写入失败', error)
  }
}

/** 构造本地问候语并写入缓存，作为远端失败时的统一回退 */
function localGreeting(dateKey: string, now: number): Greeting {
  const phrase = pickLocalGreeting(dateKey)
  writeCache({ date: dateKey, phrase, from: 'local', fetchedAt: now, copyVersion: GREETING_COPY_VERSION })
  return { date: dateKey, text: composeText(now, phrase), from: 'local' }
}

/**
 * 获取当天问候语。
 * @param now - 基准时间，默认当前；测试可传入固定时间
 * @returns 当天唯一的问候语；任何异常都回退本地池
 */
export async function getGreeting(now: number = Date.now()): Promise<Greeting> {
  const dateKey = localDateKey(now)
  const cached = readCache()
  if (cached && cached.date === dateKey) {
    // 命中缓存仍按当前时刻拼接称呼，避免凌晨缓存的「夜深了」延续到白天
    return { date: dateKey, text: composeText(now, cached.phrase), from: cached.from }
  }

  if (GREETING_SOURCE === 'remote') {
    try {
      const remote = await callCloud<RemoteGreeting>(GREETING_CLOUD_ACTION)
      if (remote && typeof remote.text === 'string' && remote.text.trim().length > 0) {
        const phrase = remote.text.trim()
        writeCache({ date: dateKey, phrase, from: 'remote', fetchedAt: now, copyVersion: GREETING_COPY_VERSION })
        return { date: dateKey, text: composeText(now, phrase), from: 'remote' }
      }
    } catch (error) {
      // 远端不可用是预期场景：负缓存当天结果，避免一次冷启动反复重试。
      console.warn('[greeting] 远端问候语不可用，回退本地池', error)
    }
  }

  return localGreeting(dateKey, now)
}
