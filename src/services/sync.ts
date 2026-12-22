/**
 * 用户态跨设备同步服务（docs/data-model.md §5.2）。
 *
 * 职责：
 * - SyncMeta 的本地读写（开关 / 间隔 / 上次与下次同步时间 / dirty / 状态）；
 * - 调 admin 云函数 getUserState / saveUserState，并用云端合并态覆盖本机权威态；
 * - 同步过程不阻断本地操作：失败时保留本机数据与 dirty，交由上层退避重试。
 *
 * 纯状态转换在 utils/sync-meta.ts，本模块只负责 Taro storage 与云端调用，
 * 使核心逻辑可脱离运行时单测。
 *
 * 身份：openid 由云函数侧 getWXContext() 获取，客户端不传也不信任何 openid。
 */
import Taro from '@tarojs/taro'
import { callCloud } from './cloud'
import { loadUserKnowledgeState, saveUserKnowledgeState } from './knowledge'
import type { UserKnowledgeState } from '@/types/knowledge'
import { describeCloudFailure } from '@/utils/cloud-error'
import {
  defaultSyncMeta,
  nextRetryAt,
  normalizeSyncMeta,
  withDirty,
  withEnabled,
  withInterval
} from '@/utils/sync-meta'
import type { SyncMeta, SyncStatus } from '@/utils/sync-meta'

/** 同步配置与运行状态的本地存储键 */
export const SYNC_META_STORAGE_KEY = 'app:sync-meta'

/** 自动同步间隔档位（从纯逻辑模块再导出，供页面直接使用） */
export { SYNC_INTERVALS, SYNC_META_SCHEMA_VERSION } from '@/utils/sync-meta'
export type { SyncMeta, SyncStatus } from '@/utils/sync-meta'

/** 同步执行结果 */
export interface SyncResult {
  success: boolean
  /** 简短结果提示，用于 Toast（微信 Toast 标题有长度上限，过长会被截断） */
  message: string
  /**
   * 失败详情：保留错误码与根因，用于页面内联展示。
   * 成功时为空串。
   */
  detail: string
  /** 同步成功后的云端合并态；失败时为 null */
  state: UserKnowledgeState | null
}

/**
 * 读取同步元数据；坏数据回退默认配置，避免脏 storage 阻断设置页。
 */
export function loadSyncMeta(): SyncMeta {
  try {
    return normalizeSyncMeta(Taro.getStorageSync(SYNC_META_STORAGE_KEY) as unknown)
  } catch {
    return defaultSyncMeta()
  }
}

/**
 * 持久化同步元数据；写入失败只记录 warn，不阻断同步流程。
 */
export function saveSyncMeta(meta: SyncMeta): SyncMeta {
  try {
    Taro.setStorageSync(SYNC_META_STORAGE_KEY, meta)
  } catch (error) {
    console.warn('[sync] 同步配置写入失败', error)
  }
  return meta
}

/**
 * 标记本地有未上传变更：所有用户操作经此写入 dirty，供下次同步上传。
 */
export function markDirty(meta: SyncMeta): SyncMeta {
  return saveSyncMeta(withDirty(meta))
}

/**
 * 开启或关闭自动同步：开启重置下次同步但不立即同步；关闭清空下次同步，保留 dirty 与最后同步时间。
 */
export function setSyncEnabled(meta: SyncMeta, enabled: boolean, now: number = Date.now()): SyncMeta {
  return saveSyncMeta(withEnabled(meta, enabled, now))
}

/**
 * 切换自动同步间隔：立即把下次同步重置为 now + 新间隔，不改最后同步时间。
 */
export function setSyncInterval(meta: SyncMeta, intervalMs: number, now: number = Date.now()): SyncMeta {
  return saveSyncMeta(withInterval(meta, intervalMs, now))
}

/** 云端返回的用户态 */
interface RemoteStatePayload {
  state: UserKnowledgeState | null
}

/**
 * 执行一次同步：上传本机完整快照 → 云端按字段合并 → 用合并态覆盖本机权威态。
 *
 * 为什么上传完整快照：用户态字段少且有上限，全量比增量队列更幂等、不丢变更。
 * 成功后本机权威态与云端一致并清 dirty；失败时原样保留本机数据与 dirty。
 *
 * @returns 同步结果（含中文提示），由调用方 Toast 展示
 */
export async function performSync(): Promise<SyncResult> {
  const metaBefore = loadSyncMeta()
  const localState = loadUserKnowledgeState()
  saveSyncMeta({ ...metaBefore, status: 'syncing', lastError: null } as SyncMeta)

  try {
    const remote = await callCloud<RemoteStatePayload>('saveUserState', { state: localState })
    const merged = remote?.state
    if (!merged || typeof merged !== 'object') throw new Error('云端返回数据为空')
    // 合并态写回本机：saveUserKnowledgeState 会补齐上限与时间戳
    saveUserKnowledgeState(merged)
    const current = loadSyncMeta()
    saveSyncMeta({
      ...current,
      dirty: false,
      status: 'success' as SyncStatus,
      lastSyncedAt: Date.now(),
      nextSyncAt: current.enabled ? Date.now() + current.intervalMs : null,
      lastError: null,
      retryCount: 0
    })
    return { success: true, message: '同步成功', detail: '', state: merged }
  } catch (error) {
    const current = loadSyncMeta()
    const raw = error instanceof Error ? error.message : '网络异常'
    // 错误可读化：微信原始 errMsg 把根因放在 errMsg: 之后，简单截断会把根因整段切掉，
    // 只剩「functions execute fail」这种无信息量的壳，排查时无从下手（见 utils/cloud-error.ts）。
    const detail = describeCloudFailure(raw)
    const retryCount = (current.retryCount || 0) + 1
    // 失败时设下次重试时间；超过退避上限则清空，等手动或启动触发
    const retryAt = nextRetryAt(retryCount)
    saveSyncMeta({
      ...current,
      status: 'failed' as SyncStatus,
      dirty: true,
      lastError: detail.slice(0, 160),
      retryCount,
      nextSyncAt: current.enabled && retryAt !== null ? retryAt : null
    })
    // Toast 标题有长度上限（过长会被微信截断），所以只放短提示；
    // 完整详情（含错误码与根因）落进 lastError 由页面内联展示。
    return { success: false, message: '同步失败', detail, state: null }
  }
}

/**
 * 读取云端用户态（首次登录拉取或手动校验时使用）。
 * 云端不可用时返回 null，由调用方决定是否沿用本机数据。
 */
export async function fetchRemoteState(): Promise<UserKnowledgeState | null> {
  try {
    const result = await callCloud<RemoteStatePayload>('getUserState')
    return result?.state ?? null
  } catch (error) {
    console.warn('[sync] 拉取云端用户态失败', error)
    return null
  }
}

/** 读取当前本地权威用户态（供调试与契约校验） */
export function readLocalState(): UserKnowledgeState {
  return loadUserKnowledgeState()
}
