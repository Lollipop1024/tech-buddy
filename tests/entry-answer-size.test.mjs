// 正文返回体积守卫：callFunction 返回体上限 1MB（真机严格执行，-501000）。
// 分片文档本身可超 1MB（数据库文档上限 16MB），但 getEntry 只返回单条，
// 因此守卫对象是「单条正文载荷」而非「整方向分片」。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const CLOUD_RESPONSE_LIMIT_BYTES = 1024 * 1024

/** 云函数返回体预算：除正文本身外，还需容纳 directionId / entryId / success 等包装字段 */
const RESPONSE_OVERHEAD_BYTES = 4 * 1024

test('当前数据集的每条正文载荷均在云函数返回体上限内', () => {
  const bundlePath = path.join(root, 'scripts/_gen/dataset-bundle.json')
  if (!fs.existsSync(bundlePath)) {
    // 构建产物不入库；缺失时以种子校验，守卫仍覆盖端上离线兜底路径。
    const seed = JSON.parse(read('src/mock/knowledge-catalog.json'))
    assert.ok(seed.entries.length > 0, '种子不应为空')
    for (const entry of seed.entries) {
      const payload = {
        answer: entry.answer || '',
        blocks: entry.blocks || [],
        diagrams: entry.diagrams || [],
        highlightedBlocks: entry.highlightedBlocks || []
      }
      const bytes = Buffer.byteLength(JSON.stringify(payload), 'utf8') + RESPONSE_OVERHEAD_BYTES
      assert.ok(bytes < CLOUD_RESPONSE_LIMIT_BYTES, `条目 ${entry.id} 正文 ${bytes} 字节超云函数返回体上限`)
    }
    return
  }

  const bundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8'))
  assert.ok(Array.isArray(bundle.catalog?.entries) && bundle.catalog.entries.length > 0, '数据集缺少条目')
  let maxBytes = 0
  let maxId = ''
  for (const entry of bundle.catalog.entries) {
    const payload = {
      answer: entry.answer || '',
      blocks: entry.blocks || [],
      diagrams: entry.diagrams || [],
      highlightedBlocks: entry.highlightedBlocks || []
    }
    const bytes = Buffer.byteLength(JSON.stringify(payload), 'utf8') + RESPONSE_OVERHEAD_BYTES
    if (bytes > maxBytes) {
      maxBytes = bytes
      maxId = entry.id
    }
    assert.ok(bytes < CLOUD_RESPONSE_LIMIT_BYTES, `条目 ${entry.id} 正文 ${bytes} 字节超云函数返回体上限`)
  }
  // 守卫余量提示：最大单条应远低于上限；若涨到接近上限需重评分片粒度。
  assert.ok(maxBytes < CLOUD_RESPONSE_LIMIT_BYTES / 2, `最大条目 ${maxId} 已达 ${maxBytes} 字节，余量不足`)
})

test('端上正文读取链路禁止整方向返回', () => {
  const service = read('src/services/knowledge.ts')
  const hook = read('src/hooks/useKnowledge.ts')
  const router = read('src/router/index.ts')

  // 详情页 hook 与跳转预取只能调用 getEntry；getEntries 仅保留给管理/诊断。
  assert.ok(!hook.includes('loadDirectionAnswers'), 'Hook 仍按整方向拉取正文')
  assert.ok(!router.includes('prefetchDirectionAnswers'), '路由仍按整方向预取正文')
  assert.ok(service.includes("callCloud<EntryAnswerResult>('getEntry'"), '服务层未调用按条读取')

  // 云函数返回体只带 entry，不得携带整片 entries。
  const catalogAction = read('cloudfunctions/admin/actions/catalog.js')
  assert.match(
    catalogAction,
    /data: \{ directionId, entryId, entry: isObject\(payload\) \? payload : null \}/,
    'getEntry 返回体结构不符合按条契约'
  )
  assert.ok(catalogAction.includes('invalidateShardCache(context.db, directionId)'), '发布后未清分片缓存')
})
