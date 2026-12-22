// 收藏点击契约：点击收藏必须真正改变状态。
//
// 复现的真实回归：上一轮为「取消收藏整组删除」引入 findFavoriteIdsForEntry，
// 它在未命中时返回 fallback [entryId]。toggleFavorite 误用该返回值的非空来判断
// 「是否已收藏」，导致未收藏时也被判为已收藏 → 走删除分支 → favorites 不变 →
// 「点击收藏无效」。本文件锁定：判定口径必须与 isFavorited 一致，
// 且删除集合只能在判定为已收藏之后才计算。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { isFavoriteEntry } from '../src/utils/favorite-resolve.ts'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const service = read('src/services/knowledge.ts')
const toggleFn = service.match(/export function toggleFavorite[\s\S]*?\n\}/)?.[0] ?? ''

/** 目录里一个真实条目形状的最小快照目标 */
const entry = {
  id: 'entry-1',
  title: '响应式原理：Vue 2 与 Vue 3 的实现有何差异？',
  directionId: 'frontend'
}

test('toggleFavorite 用 isFavoriteEntry 判定，而非 findFavoriteIdsForEntry 的返回值', () => {
  assert.ok(toggleFn, '缺少 toggleFavorite 实现')
  assert.ok(toggleFn.includes('isFavoriteEntry('), '未用 isFavoriteEntry 判定是否已收藏')
  // 不能再用 findFavoriteIdsForEntry 的返回值非空当布尔判据
  assert.ok(
    !/if\s*\(existingIds\.length\)/.test(toggleFn),
    '仍用 findFavoriteIdsForEntry 的返回值非空判断已收藏，会误判未收藏项'
  )
  // 判定必须在求删除集合之前，且只有判定为已收藏才算删除集合
  const favoritedAt = toggleFn.indexOf('const favorited =')
  const findAt = toggleFn.indexOf('findFavoriteIdsForEntry(')
  assert.ok(favoritedAt >= 0 && findAt > favoritedAt, '删除集合必须在判定为已收藏之后才计算')
})

test('未收藏的条目走追加分支（行为推演：判定为 false）', () => {
  // 空收藏 + 有快照：判定应为 false → 追加，点击生效
  const favorites = []
  const snapshots = {}
  const favorited = favorites.includes(entry.id) || isFavoriteEntry(favorites, snapshots, entry)
  assert.equal(favorited, false, '未收藏条目被误判为已收藏，点击会走删除分支导致无效')
})

test('已收藏的条目走删除分支（含按标题快照命中）', () => {
  const favorites = ['old-id-1']
  const snapshots = { 'old-id-1': { title: entry.title, directionId: 'frontend' } }
  const favorited = favorites.includes(entry.id) || isFavoriteEntry(favorites, snapshots, entry)
  assert.equal(favorited, true, '按标题快照命中的收藏应被判为已收藏')
})

test('fallback 陷阱：findFavoriteIdsForEntry 未命中仍返回 [entryId]', () => {
  // 记录该函数本身的 fallback 语义，防止将来又把它当布尔用
  const resolve = read('src/utils/favorite-resolve.ts')
  const fn = resolve.match(/export function findFavoriteIdsForEntry[\s\S]*?\n\}/)?.[0] ?? ''
  assert.ok(fn.includes('return matched.length ? matched : [entryId]'), 'fallback 语义已改变，需同步审视调用方')
})

test('isFavorited 与 toggleFavorite 使用同一判定口径', () => {
  const hooks = read('src/hooks/useKnowledge.ts')
  const isFavoritedFn = hooks.match(/const isFavorited = useCallback\([\s\S]*?\n  \)/)?.[0] ?? ''
  assert.ok(isFavoritedFn.includes('isFavoriteEntry('), 'isFavorited 用 isFavoriteEntry')
  assert.ok(toggleFn.includes('isFavoriteEntry('), 'toggleFavorite 用 isFavoriteEntry')
  assert.ok(
    isFavoritedFn.includes('state.favorites.includes(entryId)'),
    'isFavorited 的 ID 命中分支缺失'
  )
  assert.ok(
    toggleFn.includes('state.favorites.includes(entryId)'),
    'toggleFavorite 的 ID 命中分支缺失'
  )
})
