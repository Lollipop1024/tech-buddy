// 目录缓存契约测试：管理台发布/清空后必须清除用户端目录缓存。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('useKnowledge 导出并调用目录缓存清理函数', () => {
  const hook = read('src/hooks/useKnowledge.ts')
  assert.ok(hook.includes('export function invalidateCatalogCache'), '未导出缓存清理函数')
  assert.ok(hook.includes('catalogPromise = null'), '未清空目录 Promise 缓存')
  assert.ok(hook.includes('clearAnswersCache()'), '未清空正文缓存')
})

test('管理台批量导入发布后清除目录缓存', () => {
  const home = read('src/pages/admin/home/index.tsx')
  assert.ok(home.includes("import { invalidateCatalogCache } from '@/hooks/useKnowledge'"), '未引入缓存清理')
  const importCount = (home.match(/invalidateCatalogCache\(\)/g) || []).length
  assert.ok(importCount >= 2, `缓存清理调用仅 ${importCount} 处，应覆盖导入发布与清空`)
})

test('管理台草稿发布后清除目录缓存', () => {
  const draft = read('src/hooks/useAdminCatalogDraft.ts')
  assert.ok(draft.includes('invalidateCatalogCache'), '草稿发布未清除缓存')
})
