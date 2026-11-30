/**
 * 同步配置的纯逻辑（不依赖 Taro / 云端，便于单测）。
 * 涉及 storage 的读写在 services/sync.ts 中完成，本模块只处理状态转换。
 */

/** 自动同步间隔档位（毫秒） */
export const SYNC_INTERVALS = [
  { value: 60 * 60 * 1000, label: '1 小时' },
  { value: 6 * 60 * 60 * 1000, label: '6 小时' },
  { value: 24 * 60 * 60 * 1000, label: '24 小时' }
] as const

/** 同步运行状态 */
export type SyncStatus = 'idle' | 'syncing' | 'success' | 'failed'

/** 同步元数据 */
export interface SyncMeta {
  schemaVersion: string
  enabled: boolean
  intervalMs: number
  lastSyncedAt: number | null
  nextSyncAt: number | null
  dirty: boolean
  status: SyncStatus
  lastError: string | null
  retryCount: number
}

/** 同步状态当前 schema 版本 */
export const SYNC_META_SCHEMA_VERSION = '1.0.0'

/** 默认同步配置：关闭、6 小时、从未同步 */
export function defaultSyncMeta(): SyncMeta {
  return {
    schemaVersion: SYNC_META_SCHEMA_VERSION,
    enabled: false,
    intervalMs: 6 * 60 * 60 * 1000,
    lastSyncedAt: null,
    nextSyncAt: null,
    dirty: false,
    status: 'idle',
    lastError: null,
    retryCount: 0
  }
}

/** 运行状态合法性守卫 */
export function isSyncStatus(value: unknown): value is SyncStatus {
  return value === 'idle' || value === 'syncing' || value === 'success' || value === 'failed'
}

/** 间隔档位合法性守卫 */
export function isSyncInterval(value: unknown): value is number {
  return typeof value === 'number' && SYNC_INTERVALS.some((item) => item.value === value)
}

/**
 * 归一化任意输入为合法 SyncMeta；坏数据字段逐项回退默认值。
 * @param raw - storage 中读到的原始值（可能来自旧版本或被篡改）
 * @returns 合法的同步元数据
 */
export function normalizeSyncMeta(raw: unknown): SyncMeta {
  const fallback = defaultSyncMeta()
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return fallback
  const value = raw as Partial<SyncMeta>
  return {
    schemaVersion: SYNC_META_SCHEMA_VERSION,
    enabled: value.enabled === true,
    intervalMs: isSyncInterval(value.intervalMs) ? value.intervalMs : fallback.intervalMs,
    lastSyncedAt: typeof value.lastSyncedAt === 'number' ? value.lastSyncedAt : null,
    nextSyncAt: typeof value.nextSyncAt === 'number' ? value.nextSyncAt : null,
    dirty: value.dirty === true,
    status: isSyncStatus(value.status) ? value.status : 'idle',
    lastError: typeof value.lastError === 'string' ? value.lastError : null,
    retryCount: typeof value.retryCount === 'number' ? value.retryCount : 0
  }
}

/**
 * 开启或关闭自动同步：开启重置下次同步为 now + 间隔但不立即同步；关闭清空下次同步，保留 dirty 与最后同步时间。
 */
export function withEnabled(meta: SyncMeta, enabled: boolean, now: number = Date.now()): SyncMeta {
  return {
    ...meta,
    enabled,
    nextSyncAt: enabled ? now + meta.intervalMs : null,
    status: 'idle',
    lastError: null,
    retryCount: 0
  }
}

/**
 * 切换间隔档位：下次同步立即重置为 now + 新间隔，不改最后同步时间。
 * 非法档位原样返回。
 */
export function withInterval(meta: SyncMeta, intervalMs: number, now: number = Date.now()): SyncMeta {
  if (!isSyncInterval(intervalMs)) return meta
  return { ...meta, intervalMs, nextSyncAt: meta.enabled ? now + intervalMs : null }
}

/**
 * 标记有未上传变更：已 dirty 时原样返回，避免重复写入。
 */
export function withDirty(meta: SyncMeta): SyncMeta {
  if (meta.dirty) return meta
  return { ...meta, dirty: true }
}

/**
 * 判断自动同步是否到期：开关开启、有未上传变更、且已过下次同步时间。
 */
export function isAutoSyncDue(meta: SyncMeta, now: number = Date.now()): boolean {
  return meta.enabled && meta.dirty && meta.nextSyncAt !== null && now >= meta.nextSyncAt
}

/** 失败重试的退避间隔（毫秒）：1min → 5min → 15min，超过后不再自动重试 */
const RETRY_BACKOFFS = [60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000]

/**
 * 计算失败后的下一次重试时间；超过最大重试次数返回 null（等待手动或启动触发）。
 * @param retryCount - 失败次数（从 1 开始）
 * @param now - 参照时间
 */
export function nextRetryAt(retryCount: number, now: number = Date.now()): number | null {
  const index = retryCount - 1
  if (index < 0 || index >= RETRY_BACKOFFS.length) return null
  return now + RETRY_BACKOFFS[index]
}
