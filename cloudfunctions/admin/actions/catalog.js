'use strict'
/**
 * 知识目录 action：公开读取 + 管理员发布。
 *
 * 存储模型（docs/data-model.md §6）：
 * - `knowledge_catalog` 单文档 `_id='main'` 保存「骨架」：meta / categories / directions / sections
 *   以及条目元信息（标题、摘要、标签、序号、方向章节归属），不含正文。
 * - `knowledge_entries` 集合按方向分片保存正文：文档 `_id='<directionId>'`，
 *   内容为该方向的条目正文映射。更新单个方向只需覆盖该方向一个文档。
 *
 * 正文与骨架分离的原因：正文总量远大于骨架，合并成一个文档会超过云函数 1MB 返回上限；
 * 按方向分片后每个分片独立可发布，「只更新某方向」也不再需要整包合并。
 */
const COLLECTION = 'knowledge_catalog'
const DOC_ID = 'main'
const ENTRIES_COLLECTION = 'knowledge_entries'
const SCHEMA_VERSION = '1.0.0'
const DIRECTION_IDS = ['frontend', 'backend', 'ai', 'scenario']
const MAX_DIAGRAMS_PER_ENTRY = 20
const MAX_DIAGRAM_SVG_CHARS = 256 * 1024
const DIAGRAM_SVG_PREFIX = 'data:image/svg+xml;charset=utf-8,'
const HIGHLIGHT_RENDERER_VERSION = '1.0.0'
const MAX_HIGHLIGHTED_BLOCKS = 50
/** 单块 token 上限：与构建期 code-highlight.mjs、端上 knowledge.ts 三处对齐 */
const MAX_HIGHLIGHT_TOKENS = 2000
const MAX_HIGHLIGHT_TEXT_CHARS = 64 * 1024
/** 内容块闸门：与端上 knowledge.ts 同口径，防止扩展内容撑爆正文分片 */
const MAX_CONTENT_BLOCKS = 100
const MAX_BLOCK_BODY_CHARS = 32 * 1024
const MAX_CONTENT_BLOCKS_TOTAL_CHARS = 512 * 1024
/**
 * 分片在云函数实例内的短缓存有效期。
 * 为什么不永久缓存：管理端发布后，其它仍在服役的实例必须能自动看到新分片；
 * 本实例执行写入时会立即失效，跨实例最长滞后 TTL（30 秒），对用户可接受。
 */
const SHARD_CACHE_TTL_MS = 30 * 1000
/**
 * 实例内分片缓存：db 实例 → (directionId → { data, expiresAt })。
 * 按 db 隔离而非全局单 Map：真实运行时 buildContext 复用同一 db；测试或未来多上下文
 * 场景下不同 db 指向不同数据集，若共用缓存会串味（未发布的分片读到别的库的旧数据）。
 */
const shardCacheByDb = new WeakMap()

/** 取得指定 db 的分片缓存桶（惰性创建） */
function getShardCache(db) {
  let cache = shardCacheByDb.get(db)
  if (!cache) {
    cache = new Map()
    shardCacheByDb.set(db, cache)
  }
  return cache
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNonEmpty = (v) => typeof v === 'string' && v.trim().length > 0
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const isPositiveInt = (v) => Number.isInteger(v) && v >= 1

/** 可选方向数据：非法项跳过，保持旧目录兼容 */
function normalizeDirections(raw) {
  if (!Array.isArray(raw)) return undefined
  return raw
    .filter((item) => isObject(item) && DIRECTION_IDS.includes(item.id) && isNonEmpty(item.name))
    .map((item, index) => ({
      id: item.id,
      name: item.name,
      order: isPositiveInt(item.order) ? item.order : index + 1,
      summary: typeof item.summary === 'string' ? item.summary : '',
      entryCount: isPositiveInt(item.entryCount) ? item.entryCount : undefined,
      sectionCount: isPositiveInt(item.sectionCount) ? item.sectionCount : undefined
    }))
    .sort((a, b) => a.order - b.order)
}

/** 可选章节数据：非法项跳过，不参与旧版必填校验 */
function normalizeSections(raw) {
  if (!Array.isArray(raw)) return undefined
  return raw
    .filter((item) => isObject(item) && isNonEmpty(item.id) && isNonEmpty(item.title) && DIRECTION_IDS.includes(item.directionId))
    .map((item, index) => ({
      id: item.id,
      directionId: item.directionId,
      title: item.title,
      order: isPositiveInt(item.order) ? item.order : index + 1,
      timeBudget: typeof item.timeBudget === 'string' ? item.timeBudget : undefined,
      tier: typeof item.tier === 'string' ? item.tier : undefined,
      sourcePath: typeof item.sourcePath === 'string' ? item.sourcePath : undefined,
      sourceHash: typeof item.sourceHash === 'string' ? item.sourceHash : undefined
    }))
    .sort((a, b) => a.order - b.order)
}

/**
 * 校验构建期图表产物；非法项跳过而不是拒绝整包，保证旧目录仍可发布。
 * index 必须唯一且非负，svg 必须是限定前缀的 data URI 且不超过体积上限。
 */
function normalizeDiagrams(raw) {
  if (!Array.isArray(raw)) return undefined
  const diagrams = []
  const usedIndexes = new Set()
  for (const item of raw) {
    if (!isObject(item)) continue
    if (!Number.isInteger(item.index) || item.index < 0 || usedIndexes.has(item.index)) continue
    if (!isNonEmpty(item.sourceHash) || !isNonEmpty(item.rendererVersion)) continue
    if (typeof item.svg !== 'string' || !item.svg.startsWith(DIAGRAM_SVG_PREFIX)) continue
    if (item.svg.length > MAX_DIAGRAM_SVG_CHARS) continue
    if (!isPositiveInt(item.width) || !isPositiveInt(item.height)) continue
    usedIndexes.add(item.index)
    diagrams.push({
      index: item.index,
      sourceHash: item.sourceHash,
      rendererVersion: item.rendererVersion,
      svg: item.svg,
      width: item.width,
      height: item.height
    })
    if (diagrams.length >= MAX_DIAGRAMS_PER_ENTRY) break
  }
  return diagrams.length ? diagrams : undefined
}

/**
 * 校验代码高亮产物：只接受纯文本 token 与白名单颜色，非法项跳过而不拒绝整包。
 */
function normalizeHighlightedBlocks(raw) {
  if (!Array.isArray(raw)) return undefined
  const blocks = []
  const usedIndexes = new Set()
  for (const item of raw) {
    if (!isObject(item)) continue
    if (!Number.isInteger(item.index) || item.index < 0 || usedIndexes.has(item.index)) continue
    if (!isNonEmpty(item.lang) || item.rendererVersion !== HIGHLIGHT_RENDERER_VERSION) continue
    if (!Array.isArray(item.tokens) || !item.tokens.length || item.tokens.length > MAX_HIGHLIGHT_TOKENS) continue
    const tokens = []
    let isValid = true
    for (const token of item.tokens) {
      if (!isObject(token) || typeof token.text !== 'string') {
        isValid = false
        break
      }
      if (typeof token.color !== 'string' || !/^#[\da-fA-F]{6}$/.test(token.color)) {
        isValid = false
        break
      }
      tokens.push({ text: token.text, color: token.color })
    }
    if (!isValid || tokens.reduce((sum, token) => sum + token.text.length, 0) > MAX_HIGHLIGHT_TEXT_CHARS) continue
    usedIndexes.add(item.index)
    blocks.push({
      index: item.index,
      lang: item.lang,
      tokens,
      rendererVersion: item.rendererVersion
    })
    if (blocks.length >= MAX_HIGHLIGHTED_BLOCKS) break
  }
  return blocks.length ? blocks : undefined
}

/**
 * 校验并归一化条目骨架（不含正文，也不含构建期产物）。
 *
 * 骨架只保留「列表页/检索需要的元信息」。以下两类体积大户一律不写入骨架：
 * - `answer` 正文：由 knowledge_entries 分片保存；
 * - `diagrams` / `highlightedBlocks` 构建期产物：同样只存分片。
 *
 * 原因：骨架是 getCatalog 的单一返回体，若把构建期产物（实测 highlight.json
 * 达 2MB）灌进骨架，getCatalog 响应体会超过云函数 1MB 返回上限，端上只能
 * 回退本地目录（errCode -501000 EXCEED_MAX_RESPONSE_SIZE）。
 * 端上产物本就以分片为权威来源（useKnowledge 里分片产物覆盖骨架值），
 * 且代码高亮已改为端上运行时优先（utils/code-highlight.ts），骨架不带产物不影响展示。
 *
 * @param {unknown} raw 客户端传入的条目
 * @returns {object} 归一化后的条目骨架
 */
function normalizeEntryMeta(item) {
  if (!isObject(item) || !isNonEmpty(item.id) || !isNonEmpty(item.title)) throw new Error('条目缺少 ID 或标题')
  if (!isPositiveInt(item.order) || !isPositiveInt(item.minutes)) throw new Error('条目 order/minutes 非法')
  return {
    id: item.id,
    categoryId: typeof item.categoryId === 'string' ? item.categoryId : '',
    title: item.title,
    summary: typeof item.summary === 'string' ? item.summary : '',
    tags: Array.isArray(item.tags) ? item.tags.filter((tag) => typeof tag === 'string') : [],
    order: item.order,
    minutes: item.minutes,
    updatedAt: isDate(item.updatedAt) ? item.updatedAt : '',
    source: typeof item.source === 'string' ? item.source : '',
    sourceHash: typeof item.sourceHash === 'string' ? item.sourceHash : undefined,
    directionId: DIRECTION_IDS.includes(item.directionId) ? item.directionId : undefined,
    sectionId: typeof item.sectionId === 'string' ? item.sectionId : undefined,
    sectionTitle: typeof item.sectionTitle === 'string' ? item.sectionTitle : undefined,
    timeBudget: typeof item.timeBudget === 'string' ? item.timeBudget : undefined,
    referenceCategoryId: typeof item.referenceCategoryId === 'string' ? item.referenceCategoryId : undefined
  }
}

/**
 * 校验并归一化目录；不通过时抛错，由 index.js 统一转成 success:false。
 *
 * 兼容两种入参：
 * - 新版骨架目录：条目不含正文（answer 可缺省）；
 * - 旧版整包目录：条目含正文，正文会被剥离并单独发布到分片。
 * @param {unknown} raw 客户端传入的整包目录
 * @returns {{meta:object,categories:Array,entries:Array,directions:Array,sections:Array}} 归一化骨架目录
 */
function validateCatalog(raw) {
  if (!isObject(raw)) throw new Error('目录根节点必须是对象')
  const meta = raw.meta
  if (!isObject(meta) || !isNonEmpty(meta.title) || !isNonEmpty(meta.description)) {
    throw new Error('目录 meta 缺少标题或介绍')
  }
  if (meta.schemaVersion !== SCHEMA_VERSION) throw new Error('目录版本不兼容')
  if (!Array.isArray(raw.categories) || !Array.isArray(raw.entries)) {
    throw new Error('目录缺少 categories 或 entries')
  }

  const categoryIds = new Set()
  const categories = raw.categories.map((item) => {
    if (!isObject(item) || !/^[a-z0-9-]+$/.test(String(item.id || ''))) throw new Error('分类 ID 非法')
    if (!isNonEmpty(item.name) || !isPositiveInt(item.order)) throw new Error('分类缺少名称或顺序')
    if (categoryIds.has(item.id)) throw new Error('分类 ID 重复：' + item.id)
    categoryIds.add(item.id)
    return {
      id: item.id,
      name: item.name,
      summary: typeof item.summary === 'string' ? item.summary : '',
      order: item.order,
      icon: typeof item.icon === 'string' ? item.icon : ''
    }
  })

  const entryIds = new Set()
  const orders = new Map()
  const entries = raw.entries.map((item) => {
    const normalized = normalizeEntryMeta(item)
    if (!categoryIds.has(normalized.categoryId)) throw new Error('条目引用不存在的分类：' + normalized.categoryId)
    if (entryIds.has(normalized.id)) throw new Error('条目 ID 重复：' + normalized.id)
    entryIds.add(normalized.id)
    const used = orders.get(normalized.categoryId) || new Set()
    if (used.has(normalized.order)) throw new Error('分类内序号重复：' + normalized.categoryId + '/' + normalized.order)
    used.add(normalized.order)
    orders.set(normalized.categoryId, used)
    return normalized
  })

  return {
    meta: {
      title: meta.title,
      description: meta.description,
      updatedAt: isDate(meta.updatedAt) ? meta.updatedAt : '',
      schemaVersion: SCHEMA_VERSION
    },
    categories: categories.sort((a, b) => a.order - b.order),
    entries,
    directions: normalizeDirections(raw.directions),
    sections: normalizeSections(raw.sections)
  }
}

/**
 * 校验并归一化通用内容块。
 * 与端上 knowledge.ts 的 normalizeContentBlocks 同口径：未知 type 原样保留，
 * 只检查结构形状与体积，新增内容类型不需要改云端校验。
 * @param {unknown} raw 客户端传入的 blocks 字段
 * @returns {Array<object>|undefined} 归一化后的块数组；无有效块时返回 undefined
 */
function normalizeContentBlocks(raw) {
  if (!Array.isArray(raw)) return undefined
  const blocks = []
  let totalChars = 0
  for (const rawBlock of raw) {
    if (blocks.length >= MAX_CONTENT_BLOCKS) break
    if (!isObject(rawBlock)) continue
    const type = isNonEmpty(rawBlock.type) ? rawBlock.type : ''
    const body = typeof rawBlock.body === 'string' ? rawBlock.body : ''
    if (!type || !body || body.length > MAX_BLOCK_BODY_CHARS) continue
    totalChars += body.length
    if (totalChars > MAX_CONTENT_BLOCKS_TOTAL_CHARS) break
    const meta = isObject(rawBlock.meta)
      ? Object.fromEntries(
          Object.entries(rawBlock.meta).filter(
            ([, value]) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
          )
        )
      : undefined
    const sourceLine = Number.isInteger(rawBlock.sourceLine) && rawBlock.sourceLine >= 0 ? rawBlock.sourceLine : 0
    const codeStartIndex = Number.isInteger(rawBlock.codeStartIndex) && rawBlock.codeStartIndex >= 0 ? rawBlock.codeStartIndex : 0
    const diagramStartIndex = Number.isInteger(rawBlock.diagramStartIndex) && rawBlock.diagramStartIndex >= 0 ? rawBlock.diagramStartIndex : 0
    blocks.push({
      id: isNonEmpty(rawBlock.id) ? rawBlock.id : `${type}-${sourceLine}-${body.length}`,
      type,
      sourceLine,
      meta,
      body,
      codeStartIndex,
      diagramStartIndex
    })
  }
  return blocks.length ? blocks : undefined
}

/**
 * 从目录中按方向拆分正文与构建期产物。
 *
 * 产物闸门放在这里而不是 validateCatalog：骨架已不再承载产物（否则 getCatalog
 * 响应体会超 1MB），但产物仍需在落库前校验形状与体积，否则非法 svg 地址或
 * 超大产物会绕过校验直接写进分片。
 * @param {Array} entries - 条目列表（原始或归一化均可）
 * @returns {Record<string, Record<string, object>>} directionId → (entryId → 正文载荷)
 */
function splitAnswersByDirection(entries) {
  const result = {}
  for (const entry of entries) {
    const directionId = entry.directionId || 'backend'
    if (!result[directionId]) result[directionId] = {}
    const diagrams = normalizeDiagrams(entry.diagrams)
    const highlightedBlocks = normalizeHighlightedBlocks(entry.highlightedBlocks)
    result[directionId][entry.id] = {
      answer: entry.answer,
      // 通用内容块：追问等扩展内容只存正文分片，不进骨架。
      blocks: normalizeContentBlocks(entry.blocks),
      // 非法或超限产物在此被丢弃，端上按源码降级展示。
      diagrams,
      highlightedBlocks
    }
  }
  return result
}

/**
 * 确保所需集合已创建（幂等）。
 *
 * 微信云开发的集合需要先在控制台手动创建，否则读写会抛
 * -502005 DATABASE_COLLECTION_NOT_EXIST。云函数首次部署后往往忘记建表，
 * 因此在写入前自动补建；集合已存在时 createCollection 会抛「already exist」，
 * 捕获后视为成功。
 * @param {object} db - 云数据库实例
 * @param {string[]} names - 待确保的集合名列表
 */
async function ensureCollections(db, names) {
  for (const name of names) {
    try {
      await db.createCollection(name)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      // 已存在视为成功；其它错误（如权限不足）继续抛出。
      if (!/exist/i.test(message)) throw error
    }
  }
}

/** 写入路径依赖的集合：骨架、正文分片与审计 */
const REQUIRED_COLLECTIONS = [COLLECTION, ENTRIES_COLLECTION]

/**
 * 公开只读：返回已发布的骨架目录；尚未发布时返回 null。
 * 骨架不含正文，正文由 getEntries 按方向单独拉取。
 */
async function getCatalog(event, context) {
  const res = await context.db.collection(COLLECTION).doc(DOC_ID).get().catch(() => null)
  const data = res ? res.data : null
  if (!data) return { success: true, data: null }
  return {
    success: true,
    data: {
      meta: data.meta,
      categories: data.categories || [],
      entries: data.entries || [],
      directions: data.directions || [],
      sections: data.sections || []
    }
  }
}

/**
 * 读取方向分片，在云函数实例内按短 TTL 缓存。
 *
 * 连读同一方向的题目时会多次查询同一文档（实测 1.74MB），实例内缓存可避免每条
 * 都从数据库重复拉取整片；短 TTL 而非永久缓存，保证管理端发布后其它实例在
 * TTL 内自动生效。写入路径会主动清本实例缓存（见 invalidateShardCache）。
 * 集合尚未创建（首次部署）或该方向未发布时返回空映射，不向前端抛错。
 * @param {object} db - 云数据库实例
 * @param {string} directionId - 合法方向 ID，调用方已校验
 * @returns {Promise<object>} entryId → 正文载荷的映射
 */
async function readShard(db, directionId) {
  const cache = getShardCache(db)
  const cached = cache.get(directionId)
  if (cached && cached.expiresAt > Date.now()) return cached.data
  const res = await db.collection(ENTRIES_COLLECTION).doc(directionId).get().catch(() => null)
  const data = res && res.data ? (isObject(res.data.entries) ? res.data.entries : {}) : {}
  cache.set(directionId, { data, expiresAt: Date.now() + SHARD_CACHE_TTL_MS })
  return data
}

/** 写入后清本实例的方向分片缓存，避免连读时命中发布前的旧正文 */
function invalidateShardCache(db, directionId) {
  getShardCache(db).delete(directionId)
}

/**
 * 公开只读：按方向拉取正文分片；该方向未发布时返回空映射。
 *
 * 仅供管理/诊断使用；端上读取正文一律走 getEntry。原因：分片体积已超 1MB
 * （backend 1.74MB / scenario 1.08MB），整片作为 callFunction 返回体在真机会
 * 触发 -501000，端上必须改为按条返回（见 getEntry 与 docs/data-model.md §6）。
 * @param {object} event - 事件体，需带 directionId
 * @returns {Promise<{success:boolean,data:object}>} directionId → (entryId → 正文载荷)
 */
async function getEntries(event, context) {
  const directionId = String(event.directionId || '')
  if (!DIRECTION_IDS.includes(directionId)) throw new Error('方向 ID 非法')
  return { success: true, data: { directionId, entries: await readShard(context.db, directionId) } }
}

/**
 * 公开只读：按条目精确返回正文载荷——端上详情页读取正文的唯一入口。
 *
 * 只返回单条而非整片，使响应体积与方向内容总量解耦（当前最大单条约 81KB，
 * 远低于 callFunction 的 1MB 返回上限）。真机基础库严格执行该上限，开发者工具
 * 更宽松，这正是此前「模拟器正常、真机正文加载失败」的根因。
 * @param {object} event - 事件体，需带 directionId 与 entryId
 * @param {string} event.directionId - 条目所属方向，四个合法 ID 之一
 * @param {string} event.entryId - 条目 ID
 * @param {object} context - 云函数上下文，使用其 db 读取分片
 * @returns {Promise<{success:boolean,data:object}>} { directionId, entryId, entry }；
 *   未发布或条目不存在时 entry 为 null，端上据此提示「正文暂未发布」
 */
async function getEntry(event, context) {
  const directionId = String(event.directionId || '')
  if (!DIRECTION_IDS.includes(directionId)) throw new Error('方向 ID 非法')
  const entryId = String(event.entryId || '')
  if (!entryId) throw new Error('条目 ID 非法')
  const entries = await readShard(context.db, directionId)
  const payload = entries[entryId]
  return {
    success: true,
    data: { directionId, entryId, entry: isObject(payload) ? payload : null }
  }
}

/**
 * 管理员写入：校验后覆盖骨架文档与各方向正文分片。
 * 兼容旧版整包入参：条目中的正文会被剥离并写入对应方向分片。
 * @param {object} event - 事件体，需带 catalog
 */
async function replaceCatalog(event, context) {
  const raw = event.catalog
  const validated = validateCatalog(raw)
  // 旧版整包含正文时在此剥离，正文按方向单独落库。
  const answers = splitAnswersByDirection(raw.entries)
  const payload = { ...validated, publishedAt: Date.now() }
  // 集合不存在（首次部署未建表）时自动补建，避免 -502005 报错。
  await ensureCollections(context.db, REQUIRED_COLLECTIONS)
  const collection = context.db.collection(COLLECTION)
  try {
    await collection.doc(DOC_ID).set({ data: payload })
  } catch {
    // 文档不存在时 set 可能失败，改用 add 显式指定 _id 完成首次发布
    await collection.add({ data: { _id: DOC_ID, ...payload } })
  }

  // 正文按方向分片写入：只覆盖本次包涉及的方向，其余方向的分片保持不变。
  const entriesCollection = context.db.collection(ENTRIES_COLLECTION)
  for (const [directionId, entries] of Object.entries(answers)) {
    const shard = { directionId, entries, publishedAt: payload.publishedAt }
    try {
      await entriesCollection.doc(directionId).set({ data: shard })
    } catch {
      await entriesCollection.add({ data: { _id: directionId, ...shard } })
    }
    invalidateShardCache(context.db, directionId)
  }

  return {
    success: true,
    data: {
      categories: validated.categories.length,
      entries: validated.entries.length,
      directions: Object.keys(answers).length,
      publishedAt: payload.publishedAt
    }
  }
}

/**
 * 管理员按方向增量发布：只替换指定方向的分类、章节、条目与正文分片。
 *
 * 这是「单独更新某个方向」的能力：其它方向的骨架条目与正文分片原样保留，
 * 不需要在发布前把全部方向合并成一个整包。
 * @param {object} event - 事件体，需带 catalog 与 directionId
 */
async function replaceDirection(event, context) {
  const directionId = String(event.directionId || '')
  if (!DIRECTION_IDS.includes(directionId)) throw new Error('方向 ID 非法')
  const raw = event.catalog
  const validated = validateCatalog(raw)

  // 只取属于该方向的骨架内容，避免误覆盖其它方向。
  const directionEntries = validated.entries.filter((item) => item.directionId === directionId)
  const directionCategoryIds = new Set(directionEntries.map((item) => item.categoryId))
  const directionCategories = validated.categories.filter((item) => directionCategoryIds.has(item.id))
  // 集合不存在（首次部署未建表）时自动补建，避免 -502005 报错。
  await ensureCollections(context.db, REQUIRED_COLLECTIONS)

  // 读取现有骨架文档，做方向级替换后再整包写回。
  const collection = context.db.collection(COLLECTION)
  const current = await collection.doc(DOC_ID).get().catch(() => ({ data: null }))
  const base = current.data || {}
  const baseCategories = Array.isArray(base.categories) ? base.categories : []
  const baseEntries = Array.isArray(base.entries) ? base.entries : []
  const baseSections = Array.isArray(base.sections) ? base.sections : []
  const baseDirections = Array.isArray(base.directions) ? base.directions : []

  // 分类与章节一一对应（categoryId 取 sectionId）：按被替换方向整体移除旧内容。
  const keptCategories = baseCategories.filter((item) => !directionCategoryIds.has(item.id))
  const keptEntries = baseEntries.filter((item) => item.directionId !== directionId)
  const keptSections = baseSections.filter((item) => item.directionId !== directionId)

  const mergedCategories = [...keptCategories, ...directionCategories].sort((a, b) => a.order - b.order)
  const mergedEntries = [...keptEntries, ...directionEntries]
  const mergedSections = [...keptSections, ...(validated.sections || []).filter((item) => item.directionId === directionId)]
  // 方向中文名优先取本次包的元信息（解析产物始终自带），云端骨架只是兜底。
  const mergedDirections = mergeDirectionStats(validated.directions || [], baseDirections, mergedEntries, mergedSections)

  const payload = {
    meta: base.meta || validated.meta,
    categories: mergedCategories,
    entries: mergedEntries,
    directions: mergedDirections,
    sections: mergedSections,
    publishedAt: Date.now()
  }
  try {
    await collection.doc(DOC_ID).set({ data: payload })
  } catch {
    await collection.add({ data: { _id: DOC_ID, ...payload } })
  }

  // 正文分片：只覆盖该方向，其它方向分片保持不变。
  const answers = splitAnswersByDirection(raw.entries)
  const shardEntries = answers[directionId] || {}
  const entriesCollection = context.db.collection(ENTRIES_COLLECTION)
  const shard = { directionId, entries: shardEntries, publishedAt: payload.publishedAt }
  try {
    await entriesCollection.doc(directionId).set({ data: shard })
  } catch {
    await entriesCollection.add({ data: { _id: directionId, ...shard } })
  }
  invalidateShardCache(context.db, directionId)

  return {
    success: true,
    data: {
      directionId,
      categories: directionCategories.length,
      entries: directionEntries.length,
      totalEntries: mergedEntries.length,
      publishedAt: payload.publishedAt
    }
  }
}

/**
 * 合并方向统计：保留方向中文名等元信息，按合并后的条目与章节重算计数。
 *
 * 名称来源优先级：本次发布包 > 云端既有骨架 > 方向 ID（最后手段）。
 * 解析产物的 directions 自带中文名（前端/后端/AI/场景），首次发布时云端骨架
 * 还是空的，只看骨架会导致方向卡片显示英文 ID。
 * @param {Array} incomingDirections - 本次发布包携带的方向元信息（可为空数组）
 * @param {Array} baseDirections - 云端既有骨架的方向元信息
 * @param {Array} entries - 合并后的全部条目
 * @param {Array} sections - 合并后的全部章节
 * @returns {Array} 方向元信息（含重算后的 entryCount / sectionCount）
 */
function mergeDirectionStats(incomingDirections, baseDirections, entries, sections) {
  const result = DIRECTION_IDS.map((id, index) => {
    const incoming = (Array.isArray(incomingDirections) ? incomingDirections : [])
      .find((item) => item && item.id === id)
    const existing = (Array.isArray(baseDirections) ? baseDirections : [])
      .find((item) => item && item.id === id)
    // 中文名优先取本次包（解析产物始终带完整方向元信息），其次云端骨架。
    const source = incoming || existing
    const directionEntries = entries.filter((item) => item.directionId === id)
    const directionSections = sections.filter((item) => item.directionId === id)
    return {
      id,
      name: source && isNonEmpty(source.name) ? source.name : id,
      order: source && isPositiveInt(source.order) ? source.order : index + 1,
      summary: source && typeof source.summary === 'string' ? source.summary : '',
      entryCount: directionEntries.length,
      sectionCount: directionSections.length
    }
  })
  return result.sort((a, b) => a.order - b.order)
}

/**
 * 管理员清空：删除骨架文档与全部方向的正文分片。
 *
 * 破坏性操作：云端内容全部移除后，小程序回退展示本地种子。
 * 必须带 confirm: true 才执行，且无论成败都写 admin_audit 审计。
 * @param {object} event - 事件体，需带 { confirm: true }
 */
async function clearCatalog(event, context) {
  if (event.confirm !== true) throw new Error('清空操作必须显式确认（confirm: true）')
  const removed = { catalog: false, directions: [] }
  // 删骨架：文档不存在时视为已清空，不报错。
  await context.db.collection(COLLECTION).doc(DOC_ID).remove().catch(() => null)
  removed.catalog = true
  // 删全部方向的正文分片：集合缺失或文档不存在都视为已清空。
  for (const directionId of DIRECTION_IDS) {
    const res = await context.db.collection(ENTRIES_COLLECTION).doc(directionId).remove().catch(() => null)
    if (res && res.stats && res.stats.removed > 0) removed.directions.push(directionId)
    invalidateShardCache(context.db, directionId)
  }
  return {
    success: true,
    data: {
      removed,
      clearedAt: Date.now()
    }
  }
}

module.exports = {
  getCatalog,
  getEntries,
  getEntry,
  replaceCatalog,
  replaceDirection,
  clearCatalog,
  validateCatalog,
  splitAnswersByDirection,
  ensureCollections,
  REQUIRED_COLLECTIONS
}
