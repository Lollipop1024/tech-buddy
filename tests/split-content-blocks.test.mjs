// splitContentBlocks 结构化测试：覆盖代码块 / 表格（含对齐）/ 引用 / 图片（含 media 登记）
// 运行：npm run build:shared && node --test tests/split-content-blocks.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splitContentBlocks } from '../scripts/_gen/shared.mjs'

test('splitContentBlocks 识别代码块/表格/引用/图片并收集 media', () => {
  const md = [
    '普通段落一行。',
    '',
    '> 这是引用第一行',
    '> 这是引用第二行',
    '',
    '```js',
    'const a = 1',
    "console.log(a) // 注释",
    '```',
    '',
    '| 列A | 列B |',
    '| :-- | --: |',
    '| 1 | 2 |',
    '| 3 | 4 |',
    '',
    '![架构图](https://example.com/arch.png)'
  ].join('\n')

  const { blocks, media } = splitContentBlocks(md, 'u1')
  const kinds = blocks.map((b) => b.kind)

  assert.ok(kinds.includes('text'), '应有文本块')
  assert.ok(kinds.includes('code'), '应有代码块')
  assert.ok(kinds.includes('table'), '应有表格块')
  assert.ok(kinds.includes('image'), '应有图片块')

  // 引用块：连续 `>` 行合并且标记 quote
  const quote = blocks.find((b) => b.kind === 'text' && b.quote)
  assert.ok(quote, '应有 quote 文本块')
  assert.ok(quote.text.includes('这是引用第一行'))
  assert.ok(quote.text.includes('这是引用第二行'))

  // 代码块：语言与原文逐字保真
  const code = blocks.find((b) => b.kind === 'code')
  assert.equal(code.lang, 'js')
  assert.ok(code.code.includes('const a = 1'))
  assert.ok(code.code.includes('// 注释'))

  // 表格：首行表头 + 列对齐还原
  const table = blocks.find((b) => b.kind === 'table')
  assert.equal(table.hasHeader, true)
  assert.equal(table.align[0], 'left')
  assert.equal(table.align[1], 'right')
  assert.deepEqual(table.rows[0], ['列A', '列B'])
  assert.deepEqual(table.rows[1], ['1', '2'])

  // 图片：结构化到 ImageBlock + 登记 media 资产（sourceUrl 供云端按 assetId 存储）
  const img = blocks.find((b) => b.kind === 'image')
  assert.ok(img.assetId.startsWith('m'), 'assetId 应以 m 前缀')
  assert.equal(img.mime, 'image/png')
  assert.equal(img.alt, '架构图')
  assert.equal(media.length, 1, '应登记 1 个媒体资产')
  assert.equal(media[0].sourceUrl, 'https://example.com/arch.png')
  assert.equal(media[0].assetId, img.assetId, 'media.assetId 应与 ImageBlock 命中')
})

test('splitContentBlocks 无图片时不产生 media，纯文本兜底', () => {
  const { blocks, media } = splitContentBlocks('只有一行普通文本。', 'u2')
  assert.equal(media.length, 0)
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].kind, 'text')
})
