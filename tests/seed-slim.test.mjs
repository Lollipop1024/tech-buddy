'use strict'
/**
 * 本地种子瘦身契约：保证种子始终是「结构完整的最小样本」且体积在主包预算内。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const seed = JSON.parse(read('src/mock/knowledge-catalog.json'))
const script = read('scripts/slim-seed.mjs')

test('种子保留全部分类与章节，结构完整', () => {
  assert.equal(seed.directions.length, 4, '种子方向数不为 4')
  assert.ok(seed.categories.length > 0, '种子缺少分类')
  assert.ok(seed.sections.length > 0, '种子缺少章节')
  // 每个章节都至少有一条条目，保证离线兜底时列表与详情链路可走通。
  const perSection = new Map()
  for (const entry of seed.entries) {
    perSection.set(entry.categoryId, (perSection.get(entry.categoryId) ?? 0) + 1)
  }
  for (const section of seed.sections) {
    assert.ok((perSection.get(section.id) ?? 0) > 0, `章节 ${section.id} 没有任何条目`)
  }
})

test('种子四个方向都有内容', () => {
  for (const direction of seed.directions) {
    const count = seed.entries.filter((entry) => entry.directionId === direction.id).length
    assert.ok(count > 0, `方向 ${direction.id} 没有任何条目`)
  }
})

test('种子不携带构建期产物', () => {
  // 图表与代码高亮产物体积占比最高，端上缺失时按源码降级展示。
  for (const entry of seed.entries) {
    assert.ok(!('diagrams' in entry), `条目 ${entry.id} 仍携带图表产物`)
    assert.ok(!('highlightedBlocks' in entry), `条目 ${entry.id} 仍携带高亮产物`)
  }
})

test('种子体积在主包预算内', () => {
  const bytes = Buffer.byteLength(JSON.stringify(seed))
  assert.ok(bytes < 200 * 1024, `种子体积 ${(bytes / 1024).toFixed(0)}KB 超出 200KB 预算`)
})

test('瘦身脚本口径与文档一致', () => {
  assert.ok(script.includes('ENTRIES_PER_SECTION = 2'), '瘦身脚本未固定每章节保留条数')
  assert.ok(script.includes("DROPPED_ENTRY_FIELDS = ['diagrams', 'highlightedBlocks']"), '瘦身脚本未声明剔除字段')
  const doc = read('docs/data-model.md')
  assert.ok(doc.includes('### 6.1 本地种子瘦身'), 'data-model.md 缺少种子瘦身章节')
  assert.ok(doc.includes('npm run dataset:slim-seed'), 'data-model.md 未登记瘦身命令')
  const pkg = JSON.parse(read('package.json'))
  assert.ok(pkg.scripts['dataset:slim-seed'], 'package.json 未登记 dataset:slim-seed 脚本')
})

test('种子刷新脚本不会误删未参与构建条目的产物', () => {
  // dataset:seed 的源可能是解析产物（只覆盖部分条目）；
  // 若对未出现的条目执行 delete，会误删种子里的图表与高亮产物。
  const mermaid = read('scripts/render-mermaid.mjs')
  const highlight = read('scripts/render-highlight.mjs')
  for (const [name, source] of [['mermaid', mermaid], ['highlight', highlight]]) {
    assert.ok(
      source.includes('hasDiagram(entry)') || source.includes('hasHighlight(entry)'),
      `${name} 脚本缺少产物存在性判断`
    )
  }
})
