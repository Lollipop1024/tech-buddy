'use strict'
/**
 * 用户态跨设备同步 action（docs/data-model.md §5.2）。
 *
 * 存储模型：`user_knowledge_state` 集合每个 openid 一条文档，保存该用户合并后的
 * 完整 UserKnowledgeState。身份只取 cloud.getWXContext().OPENID（客户端无法伪造），
 * 忽略客户端传入的 ownerKey / openid，避免越权覆盖他人数据。
 *
 * 合并策略：按字段语义合并而非整包覆盖，保证多设备并发不丢数据——
 * favorites 取并集、history 按 entryId 去重、dailyReads 逐日取最大值、
 * readingRecords 按 ownerKey+catalogKey 分组取最新，清空历史用 tombstone 防复活。
 */

const COLLECTION = 'user_knowledge_state'
/** 账户集合：文档存在即代表该 openid 已完成登录（docs/data-model.md §5.3） */
const USERS_COLLECTION = 'users'
const SCHEMA_VERSION = '1.1.0'
const MAX_FAVORITES = 500
const MAX_HISTORY = 100
const MAX_READING_RECORDS = 8
const MAX_DAILY_DAYS = 180
const DIRECTION_IDS = ['frontend', 'backend', 'ai', 'scenario']
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * 归一化收藏标题快照：只接受「标题非空 + 方向合法」的快照。
 *
 * 快照是收藏在条目 ID 漂移后的自愈依据，宁可少存也不能存错：
 * 错误标题会把收藏指向别的条目。快照只保留仍在收藏集合里的条目，避免存储膨胀。
 * @param {unknown} raw - 未知来源的快照集合
 * @param {string[]} favorites - 归一化后的收藏 ID 列表
 * @returns {Record<string, {title: string, directionId?: string}>} 合法快照字典
 */
function normalizeTitleSnapshots(raw, favorites) {
  if (!isObject(raw)) return {}
  const favoriteIds = new Set(favorites)
  const result = {}
  for (const [entryId, value] of Object.entries(raw)) {
    if (!entryId || !favoriteIds.has(entryId) || !isObject(value)) continue
    const title = typeof value.title === 'string' ? value.title.trim() : ''
    if (!title) continue
    const directionId = DIRECTION_IDS.includes(value.directionId) ? value.directionId : undefined
    result[entryId] = directionId ? { title, directionId } : { title }
  }
  return result
}

/** 归一化用户态：非法字段丢弃、裁剪到上限；坏数据回退空态而非抛错阻断同步 */
function normalizeState(raw) {
  if (!isObject(raw)) return emptyState()
  const favorites = Array.isArray(raw.favorites)
    ? [...new Set(raw.favorites.filter((id) => typeof id === 'string' && id.length > 0))].slice(0, MAX_FAVORITES)
    : []
  const titleSnapshots = normalizeTitleSnapshots(raw.titleSnapshots, favorites)
  const history = Array.isArray(raw.history)
    ? raw.history
        .filter((item) => isObject(item) && typeof item.entryId === 'string' && typeof item.readAt === 'number')
        .map((item) => ({ entryId: item.entryId, readAt: item.readAt }))
        .sort((a, b) => b.readAt - a.readAt)
        .slice(0, MAX_HISTORY)
    : []
  const readingRecords = Array.isArray(raw.readingRecords)
    ? dedupeRecords(raw.readingRecords.filter(isValidRecord).map((item) => ({
        catalogKey: String(item.catalogKey),
        ownerKey: String(item.ownerKey),
        entryId: String(item.entryId),
        directionId: item.directionId,
        sectionId: String(item.sectionId),
        sectionTitle: String(item.sectionTitle),
        position: Number(item.position) || 0,
        total: Number(item.total) || 0,
        scrollTop: Number(item.scrollTop) || 0,
        updatedAt: Number(item.updatedAt) || 0
      })))
    : []
  const dailyReads = {}
  if (isObject(raw.dailyReads)) {
    for (const [key, value] of Object.entries(raw.dailyReads)) {
      if (DATE_KEY_RE.test(key) && typeof value === 'number' && value > 0) dailyReads[key] = value
    }
  }
  const days = Object.keys(dailyReads).sort().slice(-MAX_DAILY_DAYS)
  const trimmed = {}
  for (const key of days) trimmed[key] = dailyReads[key]
  return {
    schemaVersion: SCHEMA_VERSION,
    favorites,
    titleSnapshots,
    history,
    readingRecords,
    dailyReads: trimmed,
    historyClearedAt: typeof raw.historyClearedAt === 'number' ? raw.historyClearedAt : 0,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now()
  }
}

/** 空用户态：与端上 emptyUserState 同形状 */
function emptyState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    favorites: [],
    titleSnapshots: {},
    history: [],
    readingRecords: [],
    dailyReads: {},
    historyClearedAt: 0,
    updatedAt: Date.now()
  }
}

/** 阅读记录合法性：字段齐全且方向在四方向内 */
function isValidRecord(item) {
  return isObject(item)
    && typeof item.catalogKey === 'string' && item.catalogKey.length > 0
    && typeof item.ownerKey === 'string' && item.ownerKey.length > 0
    && typeof item.entryId === 'string' && item.entryId.length > 0
    && DIRECTION_IDS.includes(item.directionId)
    && typeof item.sectionId === 'string'
    && typeof item.sectionTitle === 'string'
}

/** 阅读记录按 ownerKey|catalogKey 去重，保留 updatedAt 最新的一条 */
function dedupeRecords(records) {
  const byKey = new Map()
  for (const record of records) {
    const key = `${record.ownerKey}|${record.catalogKey}`
    const existing = byKey.get(key)
    if (!existing || record.updatedAt >= existing.updatedAt) byKey.set(key, record)
  }
  return [...byKey.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_READING_RECORDS)
}

/**
 * 字段级合并：本地快照与云端权威态合并为新的权威态。
 * @param {object} local - 客户端上传的本地快照（已归一化）
 * @param {object} remote - 云端已存权威态（已归一化；不存在时为空态）
 * @returns {object} 合并后的权威态
 */
function mergeStates(local, remote) {
  const localClearedAt = local.historyClearedAt || 0
  const remoteClearedAt = remote.historyClearedAt || 0
  const clearedAt = Math.max(localClearedAt, remoteClearedAt)
  // 清空历史是显式意图。哪一侧的 tombstone 更新，就以那一侧的 history/dailyReads 为权威，
  // 另一侧整块丢弃——避免用 UTC 日期去比本地日期键（本地时区会把边界日算错一天）。
  // 收藏与阅读位置不受清空影响，仍按常规规则合并。
  const localClearedNewer = localClearedAt > remoteClearedAt
  const remoteClearedNewer = remoteClearedAt > localClearedAt
  const historySources = localClearedNewer ? [local.history]
    : remoteClearedNewer ? [remote.history]
      : [remote.history, local.history]
  const dailySources = localClearedNewer ? [local.dailyReads]
    : remoteClearedNewer ? [remote.dailyReads]
      : [remote.dailyReads, local.dailyReads]

  const historyByEntry = new Map()
  for (const source of historySources) {
    for (const item of source) {
      const existing = historyByEntry.get(item.entryId)
      if (!existing || item.readAt > existing.readAt) historyByEntry.set(item.entryId, item)
    }
  }
  const history = [...historyByEntry.values()]
    .sort((a, b) => b.readAt - a.readAt)
    .slice(0, MAX_HISTORY)

  const dailyReads = {}
  for (const source of dailySources) {
    for (const [key, value] of Object.entries(source || {})) {
      if (DATE_KEY_RE.test(key) && typeof value === 'number') {
        dailyReads[key] = Math.max(dailyReads[key] || 0, value)
      }
    }
  }
  const days = Object.keys(dailyReads).sort().slice(-MAX_DAILY_DAYS)
  const trimmedDaily = {}
  for (const key of days) trimmedDaily[key] = dailyReads[key]

  return {
    schemaVersion: SCHEMA_VERSION,
    favorites: [...new Set([...remote.favorites, ...local.favorites])].slice(0, MAX_FAVORITES),
    titleSnapshots: mergeTitleSnapshots(remote.titleSnapshots, local.titleSnapshots, [
      ...new Set([...remote.favorites, ...local.favorites])
    ].slice(0, MAX_FAVORITES)),
    history,
    readingRecords: dedupeRecords([...remote.readingRecords, ...local.readingRecords]),
    dailyReads: trimmedDaily,
    historyClearedAt: clearedAt,
    updatedAt: Date.now()
  }
}

/**
 * 合并收藏标题快照：以本地为准，云端补齐本地缺失的项。
 *
 * 为什么不按时间取舍：快照是「收藏瞬间的标题」，本地是刚上传的权威态，
 * 本地有值就应保留本地；云端只在本地没有对应快照时补位。
 * @param {object} remote - 云端快照
 * @param {object} local - 本地快照
 * @param {string[]} favorites - 合并后的收藏 ID 列表（快照只保留仍在收藏里的条目）
 * @returns {object} 合并后的快照
 */
function mergeTitleSnapshots(remote, local, favorites) {
  const favoriteIds = new Set(favorites)
  const result = {}
  for (const entryId of favoriteIds) {
    const localSnapshot = local && local[entryId]
    const remoteSnapshot = remote && remote[entryId]
    const picked = localSnapshot || remoteSnapshot
    if (picked) result[entryId] = picked
  }
  return result
}

/**
 * 判断服务端身份是否具备云同步资格：openid 存在、users 有账户记录且未显式跳过昵称授权。
 * 读取动作不抛错，仅返回布尔，供 getUserState 静默回退空态。
 * 字段缺省视为已同意，兼容尚无该字段的历史账户与本机替身。
 */
async function isLoggedIn(context) {
  const openid = context.cloud.getWXContext().OPENID || ''
  if (!openid) return false
  const user = await context.db.collection(USERS_COLLECTION).doc(openid).get().catch(() => ({ data: null }))
  return Boolean(user.data) && user.data.nicknameConsent !== false
}

/**
 * 写入前的同步身份守卫：未登录或跳过昵称授权均拒绝，不允许把本机数据挂到匿名/未授权账户下。
 * 拒绝时区分两种原因，返回可操作的中文提示。
 * @returns {Promise<string>} 服务端 openid
 */
async function requireLogin(context) {
  const openid = context.cloud.getWXContext().OPENID || ''
  if (!openid) throw new Error('未登录，暂不可云同步')
  if (!(await isLoggedIn(context))) {
    // 仅拒绝路径二次读取：有账户但未同意昵称时给出明确引导，而非笼统的「未登录」
    const user = await context.db.collection(USERS_COLLECTION).doc(openid).get().catch(() => ({ data: null }))
    throw new Error(user.data ? '请授权昵称后再同步' : '未登录，暂不可云同步')
  }
  return openid
}

/**
 * 读取当前用户云端用户态；未登录或首次使用时返回 null。
 * @returns {Promise<{success:boolean,data:{state:object|null}}>}
 */
async function getUserState(event, context) {
  if (!(await isLoggedIn(context))) return { success: true, data: { state: null } }
  const openid = context.cloud.getWXContext().OPENID || ''
  const res = await context.db.collection(COLLECTION).doc(openid).get().catch(() => ({ data: null }))
  if (!res.data) return { success: true, data: { state: null } }
  return { success: true, data: { state: normalizeState(res.data.state || res.data) } }
}

/**
 * 保存并合并用户态：以服务端 openid 为文档 _id，返回合并后权威态供本机覆盖。
 * @param {object} event - 需带 state（本地完整用户态快照）
 * @returns {Promise<{success:boolean,data:{state:object}}>}
 */
async function saveUserState(event, context) {
  const openid = await requireLogin(context)
  const local = normalizeState(event.state)
  await context.actions.ensureCollections(context.db, [COLLECTION])
  const collection = context.db.collection(COLLECTION)
  const current = await collection.doc(openid).get().catch(() => ({ data: null }))
  const remote = current.data ? normalizeState(current.data.state || current.data) : emptyState()
  const merged = mergeStates(local, remote)
  try {
    await collection.doc(openid).set({ data: { state: merged, updatedAt: merged.updatedAt } })
  } catch {
    // 文档不存在时 set 可能失败，用 add 带 _id 完成首次写入
    await collection.add({ data: { _id: openid, state: merged, updatedAt: merged.updatedAt } })
  }
  return { success: true, data: { state: merged } }
}

module.exports = {
  getUserState,
  saveUserState,
  normalizeState,
  mergeStates,
  isLoggedIn,
  requireLogin,
  COLLECTION,
  USERS_COLLECTION
}
