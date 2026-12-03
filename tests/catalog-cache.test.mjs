// 目录缓存契约测试：管理台发布后必须清除用户端目录缓存。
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
  assert.ok(home.includes('invalidateCatalogCache()'), '导入发布后未清除缓存')
  // 管理台只保留导入+反馈两个入口，不再有草稿发布与一键清空
  assert.ok(!home.includes('useAdminCatalogDraft'), '仍残留整包草稿 hook')
  assert.ok(!home.includes('clearCatalog'), '仍残留一键清空')
})
