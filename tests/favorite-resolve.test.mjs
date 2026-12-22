// 收藏解析契约测试：条目 ID 漂移后收藏仍能找回条目，计数与展示严格一致。
//
// 复现的原始缺陷：收藏页计数显示 2，但列表一条都渲染不出来。
// 根因是条目 ID 由内容派生（方向 + 源文件名 + 章节 + 标题），源文件改名或内容
// 重新发布后全部 ID 变化，而收藏只存 ID，计数与列表因此脱节。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import {
  buildFavoriteSnapshot,
  buildTitleIndex,
  findFavoriteIdsForEntry,
  findStaleFavoriteIds,
  isFavoriteEntry,
  LEGACY_FAVORITE_ALIASES,
  legacyAliasFor,
  normalizeFavoriteTitle,
  resolveFavorites
} from '../src/utils/favorite-resolve.ts'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

/**
 * 构造最小目录：条目只保留解析所需字段。
 * @param {Array<{id: string, title: string, directionId: string}>} entries - 条目列表
 * @returns {object} 目录对象
 */
function makeCatalog(entries) {
  return {
    meta: { title: 't', description: 'd', updatedAt: '2026-12-01', schemaVersion: '1.0.0' },
    categories: [],
    entries: entries.map((entry) => ({
      id: entry.id,
      categoryId: 'cat',
      title: entry.title,
      summary: '',
      answer: '答案',
      tags: [],
      order: 1,
      minutes: 1,
      updatedAt: '2026-12-01',
      directionId: entry.directionId
    })),
    directions: [],
    sections: []
  }
}

test('标题归一化忽略空白与大小写差异', () => {
  assert.equal(normalizeFavoriteTitle('  Vue 生命周期？ '), 'vue生命周期？')
  assert.equal(normalizeFavoriteTitle('Vue 生命周期？'), normalizeFavoriteTitle('vue生命周期？'))
  assert.equal(normalizeFavoriteTitle(''), '')
})

test('ID 命中时收藏直接映射到条目', () => {
  const catalog = makeCatalog([{ id: 'a1', title: '标题一', directionId: 'frontend' }])
  const result = resolveFavorites(catalog, ['a1'], {})
  assert.equal(result.entries.length, 1)
  assert.equal(result.entries[0].id, 'a1')
  assert.equal(result.stale.length, 0)
  assert.equal(result.recoveredCount, 0)
})

test('ID 漂移后按标题快照找回条目，计数与列表一致', () => {
  // 旧目录里条目 ID 是 old-1，重新发布后变成 new-1，收藏里存的仍是 old-1。
  const catalog = makeCatalog([{ id: 'new-1', title: '标题一', directionId: 'frontend' }])
  const snapshots = { 'old-1': { title: '标题一', directionId: 'frontend' } }
  const result = resolveFavorites(catalog, ['old-1'], snapshots)
  assert.equal(result.entries.length, 1, '漂移的收藏应被找回')
  assert.equal(result.entries[0].id, 'new-1')
  assert.equal(result.stale.length, 0, '找回后不应算作失效')
  assert.equal(result.recoveredCount, 1)
  assert.deepEqual(result.sourceIds, ['old-1'], '来源 ID 应保留旧 ID，便于取消收藏时整组删除')
})

test('找不到条目的收藏归为失效，可单独识别', () => {
  const catalog = makeCatalog([{ id: 'a1', title: '标题一', directionId: 'frontend' }])
  const result = resolveFavorites(catalog, ['a1', 'gone'], { gone: { title: '已删除的题', directionId: 'ai' } })
  assert.equal(result.entries.length, 1)
  assert.equal(result.stale.length, 1)
  assert.equal(result.stale[0].entryId, 'gone')
  assert.deepEqual(findStaleFavoriteIds(catalog, ['a1', 'gone'], { gone: { title: '已删除的题' } }), ['gone'])
})

test('目录未就绪时全部收藏判为失效，不抛错', () => {
  const result = resolveFavorites(null, ['a1'], {})
  assert.equal(result.entries.length, 0)
  assert.equal(result.stale.length, 1)
})

test('旧 ID 与新 ID 同时存在时只渲染一条，计数不虚高', () => {
  // 迁移前用户可能同时留有旧 ID 与新 ID 两条收藏记录。
  const catalog = makeCatalog([{ id: 'new-1', title: '标题一', directionId: 'frontend' }])
  const snapshots = { 'old-1': { title: '标题一', directionId: 'frontend' } }
  const result = resolveFavorites(catalog, ['new-1', 'old-1'], snapshots)
  assert.equal(result.entries.length, 1, '同一条目只能出现一次')
  assert.equal(result.stale.length, 0)
})

test('取消收藏时找出同一条目的全部 ID，避免旧 ID 残留', () => {
  const entry = {
    id: 'new-1',
    categoryId: 'cat',
    title: '标题一',
    summary: '',
    answer: '',
    tags: [],
    order: 1,
    minutes: 1,
    updatedAt: '2026-12-01',
    directionId: 'frontend'
  }
  const snapshots = { 'old-1': { title: '标题一', directionId: 'frontend' } }
  const ids = findFavoriteIdsForEntry(['new-1', 'old-1'], 'new-1', snapshots, entry)
  assert.deepEqual(ids.sort(), ['new-1', 'old-1'], '旧 ID 必须一并删除')
})

test('isFavoriteEntry 与收藏页计数同口径', () => {
  const entry = {
    id: 'new-1',
    categoryId: 'cat',
    title: '标题一',
    summary: '',
    answer: '',
    tags: [],
    order: 1,
    minutes: 1,
    updatedAt: '2026-12-01',
    directionId: 'frontend'
  }
  const snapshots = { 'old-1': { title: '标题一', directionId: 'frontend' } }
  assert.equal(isFavoriteEntry(['new-1'], snapshots, entry), true)
  assert.equal(isFavoriteEntry(['old-1'], snapshots, entry), true, '漂移的收藏仍应判定为已收藏')
  assert.equal(isFavoriteEntry([], snapshots, entry), false)
  // 方向不同不应误判为同一条目
  const other = { ...entry, id: 'x', title: '其它题', directionId: 'ai' }
  assert.equal(isFavoriteEntry(['old-1'], snapshots, other), false)
})

test('构建快照保留标题与方向', () => {
  const snapshot = buildFavoriteSnapshot({
    id: 'a1',
    categoryId: 'cat',
    title: '标题一',
    summary: '',
    answer: '',
    tags: [],
    order: 1,
    minutes: 1,
    updatedAt: '2026-12-01',
    directionId: 'frontend'
  })
  assert.equal(snapshot.title, '标题一')
  assert.equal(snapshot.directionId, 'frontend')
})

test('标题索引按方向 + 标题建立，可直接定位条目', () => {
  const catalog = makeCatalog([
    { id: 'a1', title: '标题一', directionId: 'frontend' },
    { id: 'a2', title: '标题二', directionId: 'backend' }
  ])
  const index = buildTitleIndex(catalog)
  assert.equal(index.get('frontend|标题一')?.id, 'a1')
  assert.equal(index.get('backend|标题二')?.id, 'a2')
})

test('遗留别名表把历史种子 ID 映射回标题，供存量用户自愈', () => {
  const aliases = LEGACY_FAVORITE_ALIASES
  const ids = Object.keys(aliases)
  assert.ok(ids.length > 0, '别名表为空')
  for (const id of ids) {
    const alias = legacyAliasFor(id)
    assert.ok(alias, `别名表缺少 ${id}`)
    assert.ok(alias.title.length > 0, `别名 ${id} 缺少标题`)
    assert.ok(
      ['frontend', 'backend', 'ai', 'scenario'].includes(alias.directionId),
      `别名 ${id} 的方向非法`
    )
  }
  assert.equal(legacyAliasFor('not-exist'), null)
})

test('遗留别名表中的条目能在已发布目录里找回', () => {
  // 别名表的意义就是让旧 ID 的收藏在当前目录中仍能定位到条目。
  const bundlePath = path.join(root, 'scripts/_gen/catalog-index.json')
  if (!fs.existsSync(bundlePath)) return
  const catalog = JSON.parse(fs.readFileSync(bundlePath, 'utf8'))
  const ids = Object.keys(LEGACY_FAVORITE_ALIASES)
  const resolved = resolveFavorites(catalog, ids, {})
  assert.ok(
    resolved.entries.length > 0,
    '遗留别名表应能找回历史收藏条目'
  )
  assert.ok(
    resolved.entries.length >= ids.length * 0.6,
    `遗留收藏可恢复比例过低：${resolved.entries.length}/${ids.length}`
  )
})

test('用户态升级到 1.2.0 并接受历史版本', () => {
  const types = read('src/types/knowledge.ts')
  assert.ok(types.includes("export const USER_STATE_SCHEMA_VERSION = '1.2.0'"), '用户态版本未升级')
  assert.ok(types.includes('USER_STATE_ACCEPTED_VERSIONS'), '缺少历史版本白名单')
  assert.ok(types.includes("'1.0.0'") && types.includes("'1.1.0'"), '历史版本未被接受')
  assert.ok(types.includes('titleSnapshots: Record<string, FavoriteSnapshot>'), '用户态缺少标题快照')
})

test('服务层写入快照、清理失效收藏并迁移旧 ID', () => {
  const service = read('src/services/knowledge.ts')
  for (const fn of [
    'export function toggleFavorite',
    'export function removeStaleFavorites',
    'export function backfillFavoriteSnapshots',
    'export function migrateFavoriteIds'
  ]) {
    assert.ok(service.includes(fn), `服务层缺少 ${fn}`)
  }
  // 取消收藏必须整组删除旧 ID 与新 ID
  assert.ok(service.includes('findFavoriteIdsForEntry'), '取消收藏未按同一条目的全部 ID 删除')
})

test('收藏页计数与列表同源，失效收藏单独提示', () => {
  const page = read('src/pages/favorites/index.tsx')
  assert.ok(page.includes('favoriteEntries'), '收藏页未使用解析后的收藏条目')
  assert.ok(page.includes('收藏（{favoriteCount}）'), '收藏计数未与展示同源')
  assert.ok(page.includes('const favoriteCount = favoriteEntries.length'), '收藏计数口径不一致')
  assert.ok(page.includes('staleFavorites'), '收藏页未处理失效收藏')
  assert.ok(page.includes('clearStaleFavorites'), '收藏页未提供失效收藏清理入口')
  // 不再直接用裸 ID 列表渲染
  assert.ok(!page.includes('tab === \'favorites\' ? favorites :'), '收藏页仍在用裸 ID 列表渲染')
})

test('阅读历史计数与历史列表同样同源', () => {
  // 阅读历史存在同样的隐患：旧 ID 失效后按原始条数计数会与列表对不上。
  const page = read('src/pages/favorites/index.tsx')
  assert.ok(page.includes('const historyEntries = useMemo'), '历史未按当前目录过滤')
  assert.ok(page.includes('const historyCount = historyEntries.length'), '历史计数未与列表同源')
  assert.ok(page.includes('阅读历史（{historyCount}）'), '历史标签未使用同源计数')
  assert.ok(!page.includes('阅读历史（{history.length}）'), '历史标签仍在用原始条数')
  const mine = read('src/pages/mine/index.tsx')
  assert.ok(mine.includes('const historyCount = useMemo'), '我的页历史条数未与当前目录对齐')
})
