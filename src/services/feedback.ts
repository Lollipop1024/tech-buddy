/**
 * 帮助与反馈的数据服务：云端持久化 + 本机镜像。
 *
 * 设计（docs/data-model.md §7）：
 * - 提交与状态查询经 admin 云函数落库到 `feedback` 集合，本机同时保留镜像，
 *   保证离线或云函数未部署时仍可提交、可查看历史；
 * - 云端返回后按 id 合并回镜像：云端状态/处理记录覆盖本机，本机独有记录保留；
 * - 联系方式仅管理员端可见，用户自查只返回本人记录。
 */
import Taro from '@tarojs/taro'
import { callCloud } from './cloud'

/** 反馈存储键（本机镜像） */
export const FEEDBACK_STORAGE_KEY = 'app:feedback'

/** 问题描述最小长度，与云函数校验保持一致 */
export const FEEDBACK_MIN_DESCRIPTION = 10

/** 问题描述最大长度 */
export const FEEDBACK_MAX_DESCRIPTION = 500

/** 联系方式最大长度 */
export const FEEDBACK_MAX_CONTACT = 60

/** 本机镜像最多保留条数 */
export const MAX_FEEDBACK = 50

/** 单条反馈最多附带截图数，与云函数 MAX_IMAGES 一致 */
export const FEEDBACK_MAX_IMAGES = 3

/** 单张截图上限（10MB）；chooseMedia 使用 compressed 后通常远小于此值 */
export const FEEDBACK_MAX_IMAGE_BYTES = 10 * 1024 * 1024

/** 关联题目标题快照的最大长度，与云函数 MAX_ENTRY_TITLE 一致 */
export const FEEDBACK_MAX_ENTRY_TITLE = 200

/** 反馈分类：对应表单分类 chips，与云函数 CATEGORY_IDS 一致 */
export const FEEDBACK_CATEGORIES = [
  { name: 'content', label: '内容问题' },
  { name: 'feature', label: '功能建议' },
  { name: 'ui', label: '界面体验' },
  { name: 'other', label: '其他' }
] as const

/** 反馈分类名 */
export type FeedbackCategoryName = (typeof FEEDBACK_CATEGORIES)[number]['name']

/** 反馈处理状态：pending 待处理 / processing 处理中 / resolved 已处理 */
export type FeedbackStatus = 'pending' | 'processing' | 'resolved'

/** 反馈状态选项，与云函数 STATUS_IDS 一致 */
export const FEEDBACK_STATUSES: { name: FeedbackStatus; label: string }[] = [
  { name: 'pending', label: '待处理' },
  { name: 'processing', label: '处理中' },
  { name: 'resolved', label: '已处理' }
]

/** 一条反馈记录 */
export interface FeedbackItem {
  /** 云端 _id；本机兜底记录使用本地生成的 id */
  id: string
  /** 分类名，见 FEEDBACK_CATEGORIES */
  category: FeedbackCategoryName
  /** 问题描述（用户原文） */
  description: string
  /** 联系方式，允许留空；仅管理员端可见 */
  contact: string
  /** 处理状态 */
  status: FeedbackStatus
  /** 处理记录（管理员标记状态时写入） */
  note: string
  /** 提交时间（Unix 毫秒） */
  createdAt: number
  /** 最近更新时间（Unix 毫秒），管理员处理时刷新 */
  updatedAt: number
  /** 记录来源：cloud 已同步 / local 离线暂存 */
  source: 'cloud' | 'local'
  /** 关联题目 ID；仅从详情页发起的反馈携带 */
  entryId?: string
  /** 题目标题快照（提交时写入），避免后续改名导致反馈上下文丢失 */
  entryTitle?: string
  /** 截图 fileID 列表（微信云存储），旧记录缺省为空数组 */
  images: string[]
}

/** 提交表单的入参 */
export interface FeedbackSubmit {
  category: FeedbackCategoryName
  description: string
  contact: string
  /** 关联题目 ID，可选 */
  entryId?: string
  /** 关联题目标题快照，可选 */
  entryTitle?: string
  /** 已上传到云存储的截图 fileID，最多 FEEDBACK_MAX_IMAGES 张 */
  images?: string[]
}

/** 云函数返回的记录（无 source 字段，由本机补齐） */
interface CloudFeedback {
  id: string
  category: string
  description: string
  contact: string
  status: FeedbackStatus
  note: string
  createdAt: number
  updatedAt: number
  entryId?: string
  entryTitle?: string
  images?: string[]
}

/** 截图列表归一化：过滤非 fileID，兼容旧记录缺省 images 字段 */
function toImages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((id): id is string => typeof id === 'string' && id.startsWith('cloud://')).slice(0, FEEDBACK_MAX_IMAGES)
}

/** 把云端/旧本机记录补齐为完整 FeedbackItem */
function toFeedbackItem(raw: FeedbackItem | CloudFeedback, source: 'cloud' | 'local'): FeedbackItem {
  const base = raw as FeedbackItem
  return {
    ...base,
    category: toCategory(base.category),
    images: toImages(raw.images),
    source
  }
}

/**
 * 读取并校验本机镜像；坏数据按空列表处理。
 * 当前镜像格式是按时间倒序的数组（writeMirror 写入）；早期版本曾按 id 索引存对象，
 * 这里两种格式都归一化，避免「写入后历史仍为空」的读写格式矛盾。
 */
function readMirror(): FeedbackItem[] {
  try {
    const raw = Taro.getStorageSync(FEEDBACK_STORAGE_KEY) as unknown
    const items: FeedbackItem[] = Array.isArray(raw)
      ? (raw as FeedbackItem[])
      : typeof raw === 'object' && raw !== null
        ? Object.values(raw as Record<string, FeedbackItem>)
        : []
    return items
      .filter((item) => typeof item.id === 'string' && typeof item.createdAt === 'number')
      .map((item) => toFeedbackItem(item, item.source === 'local' ? 'local' : 'cloud'))
      .slice()
  } catch {
    return []
  }
}

/** 写回本机镜像（按提交时间倒序，最多 MAX_FEEDBACK 条） */
function writeMirror(items: FeedbackItem[]): void {
  try {
    const sorted = items
      .slice()
      .sort((left, right) => right.createdAt - left.createdAt)
      .slice(0, MAX_FEEDBACK)
    Taro.setStorageSync(FEEDBACK_STORAGE_KEY, sorted)
  } catch (error) {
    console.warn('[feedback] 保存反馈镜像失败', error)
  }
}

/** 读取本机镜像（用户历史展示与离线兜底都基于它） */
export function loadFeedback(): FeedbackItem[] {
  return readMirror().sort((left, right) => right.createdAt - left.createdAt)
}

/** 表单可见字段的错误信息：未出错的字段不写入，便于就地展示与错误摘要 */
export interface FeedbackFieldErrors {
  /** 问题分类未选择时提示 */
  category?: string
  /** 问题描述过短/过长时提示 */
  description?: string
  /** 联系方式超长时提示 */
  contact?: string
}

/**
 * 按字段校验表单，供页面在字段下方就地展示错误。
 * 与 validateFeedback 共用同一套口径，避免“字段没红字但提交被拒”的不一致体验。
 * @param input - 表单当前值，字段含义见 FeedbackSubmit
 * @returns 字段名 → 中文错误；全部合法时返回空对象
 */
export function getFeedbackFieldErrors(input: FeedbackSubmit): FeedbackFieldErrors {
  const errors: FeedbackFieldErrors = {}
  const description = input.description.trim()
  if (description.length < FEEDBACK_MIN_DESCRIPTION) {
    errors.description = `问题描述至少需要 ${FEEDBACK_MIN_DESCRIPTION} 个字，请补充更多细节`
  } else if (description.length > FEEDBACK_MAX_DESCRIPTION) {
    errors.description = `问题描述不能超过 ${FEEDBACK_MAX_DESCRIPTION} 个字`
  }
  if (input.contact.trim().length > FEEDBACK_MAX_CONTACT) {
    errors.contact = `联系方式不能超过 ${FEEDBACK_MAX_CONTACT} 个字符`
  }
  if (!FEEDBACK_CATEGORIES.some((category) => category.name === input.category)) {
    errors.category = '请选择反馈分类'
  }
  return errors
}

/** 校验提交入参，与云函数同口径；返回中文错误信息或 null */
export function validateFeedback(input: FeedbackSubmit): string | null {
  // 先返回可见字段错误，保证页面就地提示与提交拦截使用同一份结果
  const fieldErrors = getFeedbackFieldErrors(input)
  for (const field of ['description', 'contact', 'category'] as const) {
    if (fieldErrors[field]) return fieldErrors[field] ?? null
  }
  if (input.images && input.images.length > FEEDBACK_MAX_IMAGES) {
    return `最多上传 ${FEEDBACK_MAX_IMAGES} 张截图`
  }
  if (input.entryTitle && input.entryTitle.length > FEEDBACK_MAX_ENTRY_TITLE) {
    return '题目标题过长，请缩短后重试'
  }
  return null
}

/**
 * 选择反馈截图：只取图片，压缩后上传以控制云存储体积。
 * 用户取消选择时返回空数组，不视为错误。
 * @param count - 还能选择的张数，最多 FEEDBACK_MAX_IMAGES
 * @returns 本地临时文件路径列表
 */
export function chooseFeedbackImages(count: number): Promise<string[]> {
  const limit = Math.max(0, Math.min(FEEDBACK_MAX_IMAGES, count))
  if (limit === 0) return Promise.resolve([])
  return new Promise((resolve) => {
    Taro.chooseMedia({
      count: limit,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (result) => resolve((result.tempFiles || []).map((file) => file.tempFilePath)),
      // 取消选择是正常交互，与上传失败区分开，交由调用方决定是否提示
      fail: () => resolve([])
    })
  })
}

/**
 * 上传单张截图到微信云存储，返回可直接写入反馈记录的 fileID。
 * 云路径带时间戳与随机后缀，避免同名覆盖；扩展名保留原文件类型。
 * @param filePath - chooseMedia 返回的本地临时路径
 * @returns 云存储 fileID
 */
export async function uploadFeedbackImage(filePath: string): Promise<string> {
  const extension = filePath.match(/\.([a-zA-Z0-9]+)$/)?.[1] ?? 'jpg'
  const cloudPath = `feedback/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`
  const result = await Taro.cloud.uploadFile({ cloudPath, filePath })
  return result.fileID
}

/**
 * 批量解析截图 fileID 为可展示的临时 URL。
 * 管理端需要展示其他用户上传的截图，云存储默认读权限允许访问，解析失败时降级为占位块。
 * @param fileIds - 反馈记录中的截图 fileID 列表
 * @returns fileID → 临时 URL 映射
 */
export async function resolveFeedbackImageUrls(fileIds: string[]): Promise<Record<string, string>> {
  const uniqueIds = [...new Set(fileIds.filter((id) => typeof id === 'string' && id.startsWith('cloud://')))]
  if (!uniqueIds.length) return {}
  try {
    const result = await Taro.cloud.getTempFileURL({ fileList: uniqueIds })
    const urls: Record<string, string> = {}
    for (const file of result.fileList || []) {
      if (file.status === 0 && file.tempFileURL) urls[file.fileID] = file.tempFileURL
    }
    return urls
  } catch (error) {
    console.warn('[feedback] 截图地址解析失败', error)
    return {}
  }
}

/** 生成本地兜底记录 id：时间戳 + 镜像条数，同毫秒不重复 */
function localItemId(mirror: FeedbackItem[]): string {
  return `fb-local-${Date.now()}-${mirror.length}`
}

/** 云端分类归一化：非法分类回退 other，避免脏数据破坏类型约束 */
function toCategory(raw: string): FeedbackCategoryName {
  const known = FEEDBACK_CATEGORIES.some((category) => category.name === raw)
  return known ? (raw as FeedbackCategoryName) : 'other'
}

/**
 * 提交反馈：优先云端落库，失败时本机暂存兜底。
 * @param input - 分类、描述、联系方式，可选题目关联与截图 fileID
 * @returns 提交后的记录（含来源标记）；任何失败都回退为本机暂存
 */
export async function submitFeedback(input: FeedbackSubmit): Promise<FeedbackItem> {
  const description = input.description.trim()
  const contact = input.contact.trim()
  const images = toImages(input.images)
  const entryId = typeof input.entryId === 'string' ? input.entryId.slice(0, 128) : undefined
  const entryTitle = typeof input.entryTitle === 'string' ? input.entryTitle.slice(0, FEEDBACK_MAX_ENTRY_TITLE) : undefined
  try {
    const cloud = await callCloud<CloudFeedback>('submitFeedback', {
      category: input.category,
      description,
      contact,
      entryId,
      entryTitle,
      images
    })
    // 云端返回体即权威数据，本机只用它的字段，避免本地截图列表与云端不一致
    const item = toFeedbackItem(cloud, 'cloud')
    // 云端成功后写入镜像，保证历史页立即可见且离线可查
    writeMirror([item, ...readMirror()])
    return item
  } catch (error) {
    // 云端不可用（未部署 / 断网）：本机暂存，避免用户反馈丢失
    console.warn('[feedback] 云端提交失败，本机暂存', error)
    const item: FeedbackItem = {
      id: localItemId(readMirror()),
      category: input.category,
      description,
      contact,
      status: 'pending',
      note: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      source: 'local',
      entryId,
      entryTitle,
      images
    }
    writeMirror([item, ...readMirror()])
    return item
  }
}

/**
 * 从云端刷新本机镜像：按 id 合并，云端状态与处理记录覆盖本机，本机独有记录保留。
 * @returns 合并后的镜像列表；云端不可用时返回当前镜像（不抛错）
 */
export async function refreshFeedback(): Promise<FeedbackItem[]> {
  try {
    const cloud = await callCloud<{ items: CloudFeedback[]; total: number }>('getMyFeedback')
    const cloudItems = Array.isArray(cloud?.items) ? cloud.items : []
    const byId = new Map(readMirror().map((item) => [item.id, item]))
    for (const item of cloudItems) {
      byId.set(item.id, toFeedbackItem(item, 'cloud'))
    }
    const merged = [...byId.values()]
    writeMirror(merged)
    return merged.sort((left, right) => right.createdAt - left.createdAt)
  } catch (error) {
    // 离线或未部署时保持本机镜像不变，用户历史仍可查看
    console.warn('[feedback] 云端刷新失败，沿用本机镜像', error)
    return loadFeedback()
  }
}

/** 清空本机镜像（破坏性操作，由页面二次确认后调用；云端记录需管理员在管理台处理） */
export function clearFeedback(): void {
  try {
    Taro.removeStorageSync(FEEDBACK_STORAGE_KEY)
  } catch (error) {
    console.warn('[feedback] 清空反馈镜像失败', error)
  }
}
