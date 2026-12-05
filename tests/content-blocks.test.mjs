// 通用内容块契约测试：解析器只识别标记语法，追问等扩展类型由注册表与渲染器承接。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { parseBlockMarker, splitContentBlocks } from '../scripts/lib/content-blocks.mjs'
import { BLOCK_TYPES, isKnownBlockType, parseBlockMeta, validateBlockMeta } from '../scripts/lib/block-types.mjs'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

/** 把 Markdown 文本按行送入块解析器，返回 answer 与 blocks */
function parse(text) {
  const lines = text.split('\n')
  const warnings = []
  const result = splitContentBlocks(lines, 0, lines.length, { sourcePath: 'fixture.md', warnings })
  return { ...result, warnings }
}

test('标记行只识别通用语法，围栏内内容与普通冒号不误判', () => {
  assert.deepEqual(parseBlockMarker('::: followup {title="为什么？"}'), {
    type: 'followup',
    metaRaw: '{title="为什么？"}',
    isClose: false
  })
  assert.deepEqual(parseBlockMarker(':::'), { type: '', metaRaw: '', isClose: true })
  assert.equal(parseBlockMarker('A:::root'), null, 'Mermaid 行内样式类不能被当作块标记')
  assert.equal(parseBlockMarker(':::中文'), null, '非 ASCII 类型标签不参与块标记')
  assert.equal(parseBlockMarker('正文里的 :: 冒号'), null)
})

test('无标记正文产出单个 body 块，answer 与原文逐字一致', () => {
  const text = '**答案：** 第一句。\n\n- 列表项\n\n```js\nconst a = 1\n```'
  const { answer, blocks, warnings } = parse(text)
  assert.equal(answer, text)
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].type, 'body')
  assert.equal(blocks[0].body, text)
  assert.equal(blocks[0].codeStartIndex, 0)
  assert.equal(blocks[0].diagramStartIndex, 0)
  assert.deepEqual(warnings, [])
})

test('追问标记被切成 followup 块，meta.title 与正文分离', () => {
  const text = [
    '**答案：** 负载因子是空间与时间的折中。',
    '',
    '::: followup {title="为什么不是 0.5？"}',
    '取 0.5 时扩容太频繁。',
    ':::',
    '',
    '尾部补充说明。'
  ].join('\n')
  const { answer, blocks, warnings } = parse(text)
  assert.equal(blocks.length, 3, '正文块 / 追问块 / 结束标记后的正文块')
  assert.deepEqual(blocks.map((block) => block.type), ['body', 'followup', 'body'])
  assert.equal(blocks[1].meta.title, '为什么不是 0.5？')
  assert.equal(blocks[1].body, '取 0.5 时扩容太频繁。')
  assert.ok(blocks[1].id.startsWith('followup-'), '块 ID 应以类型为前缀')
  // 扁平 answer 只剔除标记行，追问正文仍在原位，旧端上版本可读。
  assert.ok(answer.includes('**答案：**'))
  assert.ok(answer.includes('取 0.5 时扩容太频繁。'))
  assert.ok(!answer.includes(':::'), 'answer 不应携带块标记行')
  assert.deepEqual(warnings, [])
})

test('围栏偏移在追问块前后正确累加，产物全局序号不错位', () => {
  const text = [
    '```js',
    'const a = 1',
    '```',
    '',
    '::: followup {title="追问里的图表"}',
    '```mermaid',
    'flowchart TD',
    '  A --> B',
    '```',
    '```java',
    'class A {}',
    '```',
    ':::',
    '',
    '尾部补充说明'
  ].join('\n')
  const { blocks } = parse(text)
  const followup = blocks.find((block) => block.type === 'followup')
  assert.ok(followup)
  // 正文块已有 1 个代码围栏；追问块内先 mermaid 再 java。
  assert.equal(followup.codeStartIndex, 1)
  assert.equal(followup.diagramStartIndex, 0)
  const tail = blocks[blocks.length - 1]
  assert.equal(tail.codeStartIndex, 3, '两个围栏结束后全局代码序号为 3')
  assert.equal(tail.diagramStartIndex, 1)
})

test('围栏内的 ::: 行不切块，未闭合标记告警但保留内容', () => {
  const withFence = ['```js', '::: not-a-marker', 'const x = 1', '```', '正文'].join('\n')
  const first = parse(withFence)
  assert.equal(first.blocks.length, 1)
  assert.ok(first.blocks[0].body.includes('::: not-a-marker'))

  const unclosed = ['正文', '', '::: followup {title="未闭合"}', '追问正文'].join('\n')
  const second = parse(unclosed)
  assert.equal(second.blocks.length, 2)
  assert.equal(second.blocks[1].type, 'followup')
  assert.equal(second.warnings.length, 1)
  assert.match(second.warnings[0], /未闭合/)
})

test('类型注册表未知类型放行，已知类型按 schema 校验', () => {
  assert.ok(isKnownBlockType('followup'))
  assert.equal(isKnownBlockType('brand-new-type'), false, '未知类型无需改解析器即可进入数据流')
  assert.equal(BLOCK_TYPES.followup.collapsible, true)
  assert.deepEqual(parseBlockMeta('{title="为什么？" level=2}'), { title: '为什么？', level: 2 })
  assert.deepEqual(validateBlockMeta('followup', { title: '追问' }), { valid: true, errors: [] })
  assert.equal(validateBlockMeta('followup', {}).valid, false, '追问缺少标题应被控制台告警')
  assert.deepEqual(validateBlockMeta('brand-new-type', { anything: 1 }), { valid: true, errors: [] })
})

test('类型注册表与端上渲染、云端透传形成闭环', () => {
  const registry = read('scripts/lib/block-types.mjs')
  const answer = read('src/components/knowledge/AnswerContent.tsx')
  const parser = read('scripts/parse-interview-md.mjs')
  const cloud = read('cloudfunctions/admin/actions/catalog.js')
  const build = read('scripts/build-dataset.mjs')
  assert.ok(registry.includes('followup'), '注册表应声明追问类型')
  assert.ok(answer.includes("block.type === 'followup'"), '端上未分发追问块')
  assert.ok(answer.includes('blocks?.length'), '端上缺少 blocks 双读分支')
  assert.ok(parser.includes("import { splitContentBlocks } from './lib/content-blocks.mjs'"), '解析器未复用通用块词法')
  assert.ok(!parser.includes('function parseBlockMarker'), '解析器不应内嵌块类型语义')
  assert.ok(cloud.includes('normalizeContentBlocks'), '云端分片未透传内容块')
  assert.ok(build.includes('blocks: entry.blocks || undefined'), '构建脚本未打包内容块')
})

test('旧包兼容：无 blocks 的数据走扁平 answer 渲染', () => {
  const answer = read('src/components/knowledge/AnswerContent.tsx')
  const page = read('src/pages/entry/index.tsx')
  const types = read('src/types/knowledge.ts')
  assert.ok(answer.includes('blocks?.length ? [] : parseAnswer(answer)'), '缺少旧数据回退路径')
  assert.ok(answer.includes('<AnswerPieces pieces={flatPieces}'), '旧数据未接入片段渲染')
  assert.ok(page.includes('blocks={entry.blocks}'), '详情页未透传内容块')
  assert.ok(types.includes('blocks?: ContentBlock[]'), '领域模型缺少内容块字段')
})
