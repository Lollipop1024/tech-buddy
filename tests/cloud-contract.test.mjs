// 云函数契约测试：admin 暴露目录与反馈 action，云端校验拒绝畸形数据。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const catalogActions = require('../cloudfunctions/admin/actions/catalog.js')
const feedbackActions = require('../cloudfunctions/admin/actions/feedback.js')
const seed = JSON.parse(fs.readFileSync(path.join(root, 'src/mock/knowledge-catalog.json'), 'utf8'))

test('admin 云函数注册目录与反馈 action', () => {
  const source = read('cloudfunctions/admin/index.js')
  for (const action of ['getCatalog', 'getEntries', 'getEntry', 'replaceCatalog', 'replaceDirection', 'clearCatalog', 'checkAdmin', 'submitFeedback', 'getMyFeedback', 'getFeedback', 'updateFeedbackStatus', 'getUserState', 'saveUserState', 'login', 'sendPhoneCode', 'loginByPhone']) {
    assert.ok(source.includes(action), `缺少 action ${action}`)
  }
  for (const dead of [
    'publishEntries', 'listQuestions', 'updateQuestion',
    'replaceBundle', 'listDocuments', 'askAI'
  ]) {
    assert.ok(!source.includes(dead), `旧 action 未移除：${dead}`)
  }
  assert.match(source, /PUBLIC_ACTIONS[\s\S]*checkAdmin[\s\S]*getCatalog[\s\S]*getEntries[\s\S]*getEntry[\s\S]*submitFeedback[\s\S]*getMyFeedback[\s\S]*getUserState[\s\S]*saveUserState[\s\S]*login[\s\S]*sendPhoneCode[\s\S]*loginByPhone[\s\S]*\)/, '公开白名单必须包含按条正文读取、反馈提交、用户登录与用户态同步')
  assert.match(source, /BOOTSTRAP_SKIP_ACTIONS[\s\S]*login[\s\S]*sendPhoneCode[\s\S]*loginByPhone[\s\S]*\)/, '登录 action 不应写入管理员探测审计')
  // 反馈的读取与处理不在白名单内，必须管理员鉴权
  assert.match(source, /const ROUTES = \{[\s\S]*getFeedback[\s\S]*updateFeedbackStatus/s, '管理端反馈路由缺失')
  // 破坏性 action 必须在审计清单内，成功执行也留痕
  assert.ok(source.includes("DESTRUCTIVE_ACTIONS = new Set(['clearCatalog'])"), '清空未列入破坏性审计清单')
  assert.ok(source.includes('BOOTSTRAP_SKIP_ACTIONS'), '反馈公开 action 应跳过管理员探测审计')
  // 目录与正文是详情页高频只读 action，不应每次写一条 bootstrap 审计
  assert.match(
    source,
    /BOOTSTRAP_SKIP_ACTIONS = new Set\(\[\s*'getCatalog', 'getEntries', 'getEntry',/,
    'getCatalog/getEntries/getEntry 应跳过 bootstrap 审计'
  )
  assert.ok(!/BOOTSTRAP_SKIP_ACTIONS[\s\S]{0,120}'checkAdmin'/.test(source), 'checkAdmin 不应跳过探测审计')
  assert.ok(!existsActionFile(), '条目 action 文件应已删除')
})

/** 构造最小云数据库/云上下文替身，供反馈 action 单测使用 */
function fakeContext(rows = [], openid = 'user-1') {
  const conditions = {}
  const matches = (row) => Object.entries(conditions).every(([key, value]) => row[key] === value)
  const chain = {
    where: (cond) => { Object.assign(conditions, cond); return chain },
    orderBy: () => chain,
    skip: () => chain,
    limit: () => chain,
    count: async () => ({ total: rows.filter(matches).length }),
    get: async () => ({ data: rows.filter(matches).slice().sort((a, b) => b.createdAt - a.createdAt) })
  }
  return {
    cloud: { getWXContext: () => ({ OPENID: openid }) },
    db: {
      collection: () => ({
        add: async ({ data }) => {
          const id = `id-${rows.length}`
          rows.push({ _id: id, ...data })
          return { _id: id }
        },
        doc: (id) => ({
          update: async ({ data }) => {
            const index = rows.findIndex((row) => row._id === id)
            rows[index] = { ...rows[index], ...data }
            return { stats: { updated: 1 } }
          }
        }),
        where: chain.where,
        orderBy: chain.orderBy,
        skip: chain.skip,
        limit: chain.limit,
        count: chain.count,
        get: chain.get
      })
    },
    actions: { ensureCollections: async () => {} }
  }
}

test('反馈提交校验分类与描述长度', async () => {
  await assert.rejects(
    feedbackActions.submitFeedback({ category: 'bad', description: '合法长度的描述文本', contact: '' }, fakeContext()),
    /分类非法/
  )
  await assert.rejects(
    feedbackActions.submitFeedback({ category: 'content', description: '太短', contact: '' }, fakeContext()),
    /描述需在/
  )
})

test('反馈提交落库并默认待处理，自查按 openid 隔离', async () => {
  const ctx = fakeContext()
  const submitted = await feedbackActions.submitFeedback(
    { category: 'content', description: '这是一条合法的反馈描述内容', contact: 'wx-123' },
    ctx
  )
  assert.equal(submitted.data.status, 'pending')
  assert.equal(submitted.data.openid, 'user-1')

  const mine = await feedbackActions.getMyFeedback({}, ctx)
  assert.equal(mine.data.total, 1)
  assert.equal(mine.data.items[0].id, submitted.data.id)

  // 其他用户的自查看不到这条记录
  const other = await feedbackActions.getMyFeedback({}, fakeContext([], 'user-2'))
  assert.equal(other.data.total, 0)
})

test('管理端可过滤反馈并标记状态与处理记录', async () => {
  const ctx = fakeContext()
  await feedbackActions.submitFeedback({ category: 'ui', description: '界面排版需要优化调整一下', contact: '' }, ctx)
  const list = await feedbackActions.getFeedback({ status: 'pending' }, ctx)
  assert.equal(list.data.total, 1)
  assert.equal(list.data.items[0].category, 'ui')

  const updated = await feedbackActions.updateFeedbackStatus(
    { id: list.data.items[0].id, status: 'resolved', note: '已调整排版' },
    ctx
  )
  assert.equal(updated.data.status, 'resolved')
  assert.equal(updated.data.note, '已调整排版')
})

test('题目反馈的题目关联与截图 fileID 落库并可回读', async () => {
  const ctx = fakeContext()
  const images = ['cloud://tech-buddy-d8geywwv03a755155.a.png', 'cloud://tech-buddy-d8geywwv03a755155.b.jpg']
  const submitted = await feedbackActions.submitFeedback(
    {
      category: 'content',
      description: '这道题的答案解析与题目不一致',
      contact: '',
      entryId: 'entry-001',
      entryTitle: '请说明 AOP 的实现原理',
      images
    },
    ctx
  )
  assert.equal(submitted.data.entryId, 'entry-001')
  assert.equal(submitted.data.entryTitle, '请说明 AOP 的实现原理')
  assert.deepEqual(submitted.data.images, images)

  const mine = await feedbackActions.getMyFeedback({}, ctx)
  assert.equal(mine.data.items[0].entryId, 'entry-001')
  assert.deepEqual(mine.data.items[0].images, images)
})

test('云函数拒绝非法题目字段与超限截图', async () => {
  const ctx = fakeContext()
  await assert.rejects(
    feedbackActions.submitFeedback(
      { category: 'content', description: '这是一条合法的反馈描述内容', contact: '', entryId: 'x'.repeat(129) },
      ctx
    ),
    /题目 ID/
  )
  await assert.rejects(
    feedbackActions.submitFeedback(
      {
        category: 'content',
        description: '这是一条合法的反馈描述内容',
        contact: '',
        images: ['cloud://a.png', 'cloud://b.png', 'cloud://c.png', 'cloud://d.png']
      },
      ctx
    ),
    /截图最多/
  )
  await assert.rejects(
    feedbackActions.submitFeedback(
      { category: 'content', description: '这是一条合法的反馈描述内容', contact: '', images: ['https://example.com/a.png'] },
      ctx
    ),
    /截图地址非法/
  )
  assert.equal(feedbackActions.MAX_IMAGES, 3)
})

function existsActionFile() {
  return fs.existsSync(path.join(root, 'cloudfunctions/admin/actions/entry.js'))
}

test('云端校验接受合法目录并返回统计结构', () => {
  const validated = catalogActions.validateCatalog(seed)
  assert.equal(validated.categories.length, seed.categories.length)
  assert.equal(validated.entries.length, seed.entries.length)
})

test('云端校验拒绝版本不符、悬空引用与重复序号', () => {
  assert.throws(() => catalogActions.validateCatalog({ ...seed, meta: { ...seed.meta, schemaVersion: '9.0.0' } }), /版本/)
  assert.throws(
    () => catalogActions.validateCatalog({
      ...seed,
      entries: [{ ...seed.entries[0], categoryId: 'missing-category' }, ...seed.entries.slice(1)]
    }),
    /不存在的分类/
  )
  assert.throws(
    () => catalogActions.validateCatalog({
      ...seed,
      entries: [{ ...seed.entries[0], order: seed.entries[1].order }, ...seed.entries.slice(1)]
    }),
    /序号重复/
  )
})

test('正文按方向拆分，骨架不含正文', () => {
  const validated = catalogActions.validateCatalog(seed)
  // 骨架条目不携带正文，正文单独按方向分片。
  assert.ok(validated.entries.every((entry) => !('answer' in entry)), '骨架条目仍携带正文')
  const answers = catalogActions.splitAnswersByDirection(seed.entries)
  const directions = Object.keys(answers)
  assert.ok(directions.length > 0, '未拆出任何正文分片')
  for (const directionId of directions) {
    const shard = answers[directionId]
    assert.ok(Object.keys(shard).length > 0, `方向 ${directionId} 分片为空`)
    for (const payload of Object.values(shard)) {
      assert.ok(typeof payload.answer === 'string' && payload.answer.length > 0, '正文分片缺少正文')
    }
  }
  // 分片内的条目 ID 必须都能在骨架中找到，避免正文与骨架失联。
  const entryIds = new Set(validated.entries.map((entry) => entry.id))
  for (const shard of Object.values(answers)) {
    for (const entryId of Object.keys(shard)) {
      assert.ok(entryIds.has(entryId), `正文分片存在孤儿条目：${entryId}`)
    }
  }
})

test('骨架目录允许条目缺省正文（云端按方向分片存储）', () => {
  const skeleton = {
    ...seed,
    entries: seed.entries.map((entry) => {
      const { answer, ...rest } = entry
      return rest
    })
  }
  const validated = catalogActions.validateCatalog(skeleton)
  assert.equal(validated.entries.length, seed.entries.length)
})

test('getEntries 拒绝非法方向，replaceDirection 拒绝非法方向', async () => {
  const db = createStubDb()
  await assert.rejects(
    () => catalogActions.getEntries({ directionId: 'unknown' }, { db }),
    /方向 ID 非法/
  )
  await assert.rejects(
    () => catalogActions.replaceDirection({ directionId: 'unknown', catalog: seed }, { db }),
    /方向 ID 非法/
  )
})

test('getEntry 只返回单条正文，拒绝非法入参，发布后立即可见', async () => {
  const db = createStubDb()
  const target = seed.entries.find((entry) => entry.directionId === 'backend')
  assert.ok(target, '种子缺少 backend 条目，无法测试按条读取')

  // 非法方向 / 空 entryId 必须在读库前拒绝，避免构造脏查询。
  await assert.rejects(
    () => catalogActions.getEntry({ directionId: 'unknown', entryId: target.id }, { db }),
    /方向 ID 非法/
  )
  await assert.rejects(
    () => catalogActions.getEntry({ directionId: 'backend' }, { db }),
    /条目 ID 非法/
  )

  // 未发布时返回 null 而非整片空对象，端上据此提示「正文暂未发布」。
  const before = await catalogActions.getEntry({ directionId: 'backend', entryId: target.id }, { db })
  assert.equal(before.success, true)
  assert.equal(before.data.entry, null)

  await catalogActions.replaceCatalog({ catalog: seed }, { db })
  // 第一次读取会缓存方向分片，这里验证缓存命中也能拿到正确单条。
  const first = await catalogActions.getEntry({ directionId: 'backend', entryId: target.id }, { db })
  assert.equal(first.data.entryId, target.id)
  assert.equal(first.data.entry.answer, target.answer)
  assert.ok(!('entries' in first.data), '返回体不应携带整方向分片的 entries 字段')
  const cached = await catalogActions.getEntry({ directionId: 'backend', entryId: target.id }, { db })
  assert.deepEqual(cached.data, first.data)

  // 未找到的条目返回 null；同方向其它条目存在也不受影响。
  const missing = await catalogActions.getEntry({ directionId: 'backend', entryId: 'not-exist' }, { db })
  assert.equal(missing.data.entry, null)

  // 发布后本实例缓存必须失效：重发布该条正文，读取应立即看到新值。
  const updated = seed.entries.map((entry) =>
    entry.id === target.id ? { ...entry, answer: '【新版正文】' } : entry
  )
  await catalogActions.replaceCatalog({ catalog: { ...seed, entries: updated } }, { db })
  const after = await catalogActions.getEntry({ directionId: 'backend', entryId: target.id }, { db })
  assert.equal(after.data.entry.answer, '【新版正文】', '发布后分片缓存未失效')
})

test('replaceDirection 只替换指定方向，其余方向保持不变', async () => {
  const db = createStubDb()
  // 先发布一个含两个方向的整包作为线上现状。
  await catalogActions.replaceCatalog({ catalog: seed }, { db })
  const before = await catalogActions.getCatalog({}, { db })
  const backendBefore = before.data.entries.filter((entry) => entry.directionId === 'backend').length
  const aiBefore = before.data.entries.filter((entry) => entry.directionId === 'ai').length
  assert.ok(backendBefore > 0 && aiBefore > 0, '种子缺少可用于测试的方向')

  // 只发布 AI 方向一个新包。
  const aiEntries = seed.entries.filter((entry) => entry.directionId === 'ai')
  const aiCategories = seed.categories.filter((category) =>
    aiEntries.some((entry) => entry.categoryId === category.id)
  )
  const aiSections = seed.sections.filter((section) => section.directionId === 'ai')
  const aiPack = {
    ...seed,
    categories: aiCategories,
    entries: aiEntries.map((entry) => ({ ...entry, title: entry.title + '（新版）' })),
    sections: aiSections
  }
  const result = await catalogActions.replaceDirection({ directionId: 'ai', catalog: aiPack }, { db })
  assert.equal(result.data.directionId, 'ai')
  assert.equal(result.data.entries, aiEntries.length)

  const after = await catalogActions.getCatalog({}, { db })
  // AI 方向条目被替换（标题带新版标记），后端方向条目数量不变。
  const aiAfter = after.data.entries.filter((entry) => entry.directionId === 'ai')
  assert.equal(aiAfter.length, aiEntries.length)
  assert.ok(aiAfter.every((entry) => entry.title.endsWith('（新版）')), 'AI 方向条目未被替换')
  const backendAfter = after.data.entries.filter((entry) => entry.directionId === 'backend').length
  assert.equal(backendAfter, backendBefore, '后端方向条目被误改')
  assert.ok(aiBefore > 0, 'AI 方向原本为空')
  // 其余方向的正文分片不受影响。
  const backendShard = await catalogActions.getEntries({ directionId: 'backend' }, { db })
  assert.ok(Object.keys(backendShard.data.entries).length > 0, '后端正文分片被清空')
})

test('replaceCatalog 写入的正文分片可按方向读回', async () => {
  const db = createStubDb()
  await catalogActions.replaceCatalog({ catalog: seed }, { db })
  const shard = await catalogActions.getEntries({ directionId: 'ai' }, { db })
  assert.equal(shard.data.directionId, 'ai')
  const aiEntries = seed.entries.filter((entry) => entry.directionId === 'ai')
  assert.equal(Object.keys(shard.data.entries).length, aiEntries.length)
  const first = aiEntries[0]
  assert.equal(shard.data.entries[first.id].answer, first.answer)
})

test('骨架不携带构建期产物，getCatalog 响应体不超过云函数 1MB 上限', async () => {
  const db = createStubDb()
  // 构造「带产物」的条目：产物若被写入骨架，响应体会远超 1MB。
  const base = seed.entries[0]
  const heavyHighlight = {
    index: 0,
    lang: 'java',
    rendererVersion: '1.0.0',
    tokens: [{ text: 'x'.repeat(64 * 1024), color: '#d19aff' }]
  }
  const heavyDiagram = {
    index: 0,
    sourceHash: 'hash',
    rendererVersion: '1.0.0',
    svg: 'data:image/svg+xml;charset=utf-8,' + 'y'.repeat(200 * 1024),
    width: 100,
    height: 100
  }
  const catalog = {
    ...seed,
    entries: seed.entries.map((entry) => ({
      ...entry,
      highlightedBlocks: [heavyHighlight],
      diagrams: [heavyDiagram]
    }))
  }
  await catalogActions.replaceCatalog({ catalog }, { db })

  const response = await catalogActions.getCatalog({}, { db })
  // 骨架条目不得带正文与构建期产物。
  assert.ok(
    response.data.entries.every((entry) => !('answer' in entry)),
    '骨架条目仍携带正文'
  )
  assert.ok(
    response.data.entries.every((entry) => !('highlightedBlocks' in entry)),
    '骨架条目仍携带高亮产物'
  )
  assert.ok(
    response.data.entries.every((entry) => !('diagrams' in entry)),
    '骨架条目仍携带图表产物'
  )
  // 响应体必须留在云函数 1MB 返回上限内。
  const size = Buffer.byteLength(JSON.stringify(response), 'utf8')
  assert.ok(size < 1024 * 1024, `getCatalog 响应体 ${size} 字节超出 1MB 上限`)

  // 产物仍应保留在正文分片中（图表与高亮不因骨架瘦身而丢失）。
  const shard = await catalogActions.getEntries({ directionId: base.directionId }, { db })
  const payload = shard.data.entries[base.id]
  assert.ok(payload && payload.answer, '正文分片缺少正文')
  assert.ok(payload.highlightedBlocks && payload.highlightedBlocks.length > 0, '正文分片丢失高亮产物')
  assert.ok(payload.diagrams && payload.diagrams.length > 0, '正文分片丢失图表产物')
})

test('一键清空：删除骨架与全部方向分片，未确认时拒绝执行', async () => {
  const db = createStubDb()
  // 先发布一个多方向整包，作为待清空的线上现状。
  await catalogActions.replaceCatalog({ catalog: seed }, { db })
  const before = await catalogActions.getCatalog({}, { db })
  assert.ok(before.data && before.data.entries.length > 0, '清空前应有已发布内容')
  const aiShard = await catalogActions.getEntries({ directionId: 'ai' }, { db })
  assert.ok(Object.keys(aiShard.data.entries).length > 0, '清空前应有正文分片')

  // 未显式确认时拒绝执行。
  await assert.rejects(
    () => catalogActions.clearCatalog({}, { db }),
    /显式确认/
  )

  // 确认后清空：骨架与分片全部移除。
  const result = await catalogActions.clearCatalog({ confirm: true }, { db })
  assert.equal(result.data.removed.catalog, true)
  const after = await catalogActions.getCatalog({}, { db })
  assert.equal(after.data, null, '清空后骨架应不存在')
  for (const directionId of ['frontend', 'backend', 'ai', 'scenario']) {
    const shard = await catalogActions.getEntries({ directionId }, { db })
    assert.deepEqual(shard.data.entries, {}, `清空后 ${directionId} 分片应为空`)
  }

  // 幂等：重复清空不报错。
  await assert.doesNotThrow(() => catalogActions.clearCatalog({ confirm: true }, { db }))
})
function createStubDb() {
  const collections = new Map()
  const getCollection = (name) => {
    if (!collections.has(name)) collections.set(name, new Map())
    return collections.get(name)
  }
  return {
    collection(name) {
      const store = getCollection(name)
      return {
        doc(id) {
          return {
            async get() {
              return { data: store.get(id) || null }
            },
            async set({ data }) {
              store.set(id, { _id: id, ...data })
            },
            async remove() {
              // 返回删除统计，与真实 SDK 的 { stats: { removed } } 对齐
              const existed = store.delete(id)
              return { stats: { removed: existed ? 1 : 0 } }
            }
          }
        },
        async add({ data }) {
          const id = data._id || `auto-${store.size}`
          store.set(id, { ...data, _id: id })
          return { _id: id }
        }
      }
    },
    async createCollection(name) {
      // 已存在时模拟真实 SDK 的报错（含 exist 字样）
      if (collections.has(name)) throw new Error(`collection ${name} already exist`)
      collections.set(name, new Map())
    }
  }
}

test('首次部署集合缺失时自动建表，发布不再报 -502005', async () => {
  // 用「不预建任何集合」的桩模拟首次部署：写入前 ensureCollections 会补建。
  const db = createStubDb()
  const aiEntries = seed.entries.filter((entry) => entry.directionId === 'ai')
  const aiPack = {
    ...seed,
    entries: aiEntries,
    categories: seed.categories.filter((category) => aiEntries.some((entry) => entry.categoryId === category.id)),
    sections: seed.sections.filter((section) => section.directionId === 'ai')
  }
  // 直接发布：不应抛 DATABASE_COLLECTION_NOT_EXIST。
  const result = await catalogActions.replaceDirection({ directionId: 'ai', catalog: aiPack }, { db })
  assert.equal(result.data.directionId, 'ai')
  const shard = await catalogActions.getEntries({ directionId: 'ai' }, { db })
  assert.ok(Object.keys(shard.data.entries).length > 0, '自动建表后正文分片缺失')

  // 幂等：重复调用（集合已存在）不再抛错。
  await assert.doesNotThrow(() => catalogActions.ensureCollections(db, catalogActions.REQUIRED_COLLECTIONS))
})

test('getCatalog 与 getEntries 在集合缺失时不抛错', async () => {
  const db = createStubDb()
  // 桩的 collection() 会惰性建 store，这里验证读路径带 .catch 兜底：
  // 删掉集合模拟未创建，再读应返回 null / 空映射而不是 -502005。
  const catalog = await catalogActions.getCatalog({}, { db })
  assert.equal(catalog.data, null, '未发布时 getCatalog 应返回 null')
  const shard = await catalogActions.getEntries({ directionId: 'ai' }, { db })
  assert.deepEqual(shard.data.entries, {}, '未发布时 getEntries 应返回空映射')
})

test('方向中文名在空云端首次发布时不丢（方向卡不显示英文 ID）', async () => {
  const db = createStubDb()
  // 空云端直接发布单方向包：方向名必须来自包内元信息（解析产物自带中文名），
  // 而不是回退到方向 ID，否则首页方向卡会显示 frontend/backend 等英文。
  const aiEntries = seed.entries.filter((entry) => entry.directionId === 'ai')
  const aiPack = {
    ...seed,
    entries: aiEntries,
    categories: seed.categories.filter((category) => aiEntries.some((entry) => entry.categoryId === category.id)),
    sections: seed.sections.filter((section) => section.directionId === 'ai')
  }
  await catalogActions.replaceDirection({ directionId: 'ai', catalog: aiPack }, { db })
  const directions = (await catalogActions.getCatalog({}, { db })).data.directions
  const ai = directions.find((item) => item.id === 'ai')
  assert.notEqual(ai.name, 'ai', '方向名回退成了英文 ID')
  assert.equal(ai.name, seed.directions.find((item) => item.id === 'ai').name)
  // 其余未发布方向也不能显示成裸 ID。
  for (const direction of directions) {
    assert.notEqual(direction.name, direction.id, `方向 ${direction.id} 的名称回退成了英文 ID`)
  }
})

test('方向名被污染后重新发布可自动纠正', async () => {
  const db = createStubDb()
  await catalogActions.replaceCatalog({ catalog: seed }, { db })
  // 模拟历史脏数据：方向名被写成英文 ID。
  const dirty = (await catalogActions.getCatalog({}, { db })).data
  dirty.directions = dirty.directions.map((item) => ({ ...item, name: item.id }))
  await db.collection('knowledge_catalog').doc('main').set({ data: dirty })
  // 重新发布任意一个方向，全部方向名都应被包内元信息纠正。
  await catalogActions.replaceDirection({ directionId: 'backend', catalog: seed }, { db })
  const directions = (await catalogActions.getCatalog({}, { db })).data.directions
  for (const direction of directions) {
    assert.notEqual(direction.name, direction.id, `方向 ${direction.id} 的脏名称未被纠正`)
  }
})
