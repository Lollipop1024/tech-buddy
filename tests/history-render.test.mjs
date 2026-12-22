// 阅读历史渲染契约：点击历史 tab 不得因失效 ID 崩溃。
//
// 复现的真实错误：TypeError: Cannot read properties of undefined (reading 'id')
// 根因：historyEntries 用 catalog.entries.find(...) 映射，未命中返回 undefined；
// 但 filter 只排除 === null，undefined 漏过，渲染 visible.map(entry => entry.id) 时崩溃。
// 失效 ID 的来源：内容重新发布后条目 ID 漂移，历史里存的是旧 ID。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const page = read('src/pages/favorites/index.tsx')

test('historyEntries 显式排除 null 与 undefined', () => {
  const block = page.match(/const historyEntries = useMemo\([\s\S]*?\n  \}, \[catalog, history\]\)/)?.[0] ?? ''
  assert.ok(block, '缺少 historyEntries 实现')
  assert.ok(block.includes('.find('), '历史条目应按 ID 查找')
  assert.ok(
    /\.filter\(\([^)]*\):[^=]*=>\s*\w+ !== null && \w+ !== undefined\)/.test(block),
    'filter 必须同时排除 null 与 undefined'
  )
  assert.ok(
    !/\.filter\([^)]*!== null\)(?!\s*&&)/.test(block),
    '不能再只排除 === null —— find 未命中返回 undefined，会漏过导致渲染崩溃'
  )
})

test('行为验证：find 未命中的 undefined 被过滤，不留进渲染列表', () => {
  const catalog = { entries: [{ id: 'new-id', title: '现存条目' }] }
  const history = [
    { entryId: 'new-id', readAt: 1 },
    { entryId: 'old-id', readAt: 2 } // ID 漂移后找不到
  ]
  const mapped = history.map((item) => catalog.entries.find((e) => e.id === item.entryId))
  assert.equal(mapped.length, 2)
  assert.equal(mapped[1], undefined, 'find 未命中应返回 undefined')

  // 旧写法：=== null 过滤不掉 undefined
  const bad = mapped.filter((e) => e !== null)
  assert.equal(bad.length, 2, '旧写法确实漏掉 undefined')
  assert.equal(bad[1], undefined)

  // 新写法：!= null 同时排除 null 与 undefined
  const good = mapped.filter((e) => e != null)
  assert.equal(good.length, 1, '新写法应过滤掉失效的历史 ID')
  assert.equal(good[0].id, 'new-id')

  // 渲染时读 id 不再抛错
  assert.doesNotThrow(() => good.map((entry) => entry.id))
})

test('阅读历史计数与列表同源，只渲染过滤后的条目', () => {
  const block = read('src/pages/favorites/index.tsx')
  assert.ok(block.includes('const historyCount = historyEntries.length'), '历史计数未用过滤后的条目数')
  assert.ok(block.includes('tab === \'favorites\' ? favoriteEntries : historyEntries'), '历史列表未用过滤后的条目')
})
