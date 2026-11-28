/**
 * 管理端 action 封装：只暴露云函数 admin 的契约。
 * 所有写操作由云函数二次鉴权，前端 AdminGate 仅做体验层拦截。
 */
import { callCloud } from './cloud'
import type { CheckAdminResult } from '@/types/admin'
import type { DirectionId, KnowledgeCatalog } from '@/types/knowledge'
import type { FeedbackItem, FeedbackStatus } from './feedback'

/** 会话层：只取云端布尔，不持久化、不进全局 store */
export function checkAdmin(): Promise<CheckAdminResult> {
  return callCloud<CheckAdminResult>('checkAdmin')
}

/** 公开只读：拉取云端已发布目录骨架；null 表示尚未发布 */
export function fetchPublishedCatalog(): Promise<KnowledgeCatalog | null> {
  return callCloud<KnowledgeCatalog | null>('getCatalog')
}

/** replaceCatalog 返回体：callCloud 已解包 result.data */
export interface PublishCatalogResult {
  categories: number
  entries: number
  /** 本次写入的方向分片数量 */
  directions: number
  publishedAt: number
}

/** 管理员整包覆盖发布；目录结构由云函数 normalizeCatalog 等价校验 */
export function publishCatalog(catalog: KnowledgeCatalog): Promise<PublishCatalogResult> {
  return callCloud<PublishCatalogResult>('replaceCatalog', { catalog })
}

/** replaceDirection 返回体：只替换单个方向，其余方向原样保留 */
export interface PublishDirectionResult {
  directionId: DirectionId
  /** 本方向替换的专题数 */
  categories: number
  /** 本方向替换的条目数 */
  entries: number
  /** 合并后云端条目总数 */
  totalEntries: number
  publishedAt: number
}

/**
 * 按方向增量发布：只替换指定方向的内容，其余方向保持不变。
 * 用于「只更新某一个方向的面试题」，无需先把所有方向合并成一个整包。
 */
export function publishDirection(
  catalog: KnowledgeCatalog,
  directionId: DirectionId
): Promise<PublishDirectionResult> {
  return callCloud<PublishDirectionResult>('replaceDirection', { catalog, directionId })
}

/** clearCatalog 返回体：云端内容已全部清空 */
export interface ClearCatalogResult {
  /** 被删除内容的清单：骨架与有数据的方向分片 */
  removed: { catalog: boolean; directions: string[] }
  clearedAt: number
}

/**
 * 一键清空云端全部数据集（骨架 + 四个方向正文分片）。
 * 破坏性操作：清空后小程序回退展示本地种子，需要重新导入数据包。
 * 云函数侧要求 confirm: true，且无论成败都写审计。
 */
export function clearCatalog(): Promise<ClearCatalogResult> {
  return callCloud<ClearCatalogResult>('clearCatalog', { confirm: true })
}

/** 管理员反馈列表返回体 */
export interface FeedbackListResult {
  items: FeedbackItem[]
  total: number
}

/** 反馈列表筛选条件（均为可选，空表示不过滤） */
export interface FeedbackFilter {
  status?: FeedbackStatus
  category?: string
  limit?: number
  offset?: number
}

/**
 * 管理员查看反馈列表：支持按状态 / 分类过滤，返回全部记录（含联系方式）。
 * 云函数侧二次鉴权，普通用户调用会被拒绝。
 */
export function fetchFeedbackList(filter: FeedbackFilter = {}): Promise<FeedbackListResult> {
  return callCloud<FeedbackListResult>('getFeedback', filter)
}

/** 管理员处理反馈：标记状态并追加处理记录 */
export function updateFeedbackStatus(
  id: string,
  status: FeedbackStatus,
  note: string
): Promise<{ id: string; status: FeedbackStatus; note: string }> {
  return callCloud<{ id: string; status: FeedbackStatus; note: string }>(
    'updateFeedbackStatus',
    { id, status, note }
  )
}
