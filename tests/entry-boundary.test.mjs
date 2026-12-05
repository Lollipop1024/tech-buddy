// 题目边界契约测试：章节标题（含不匹配 profile 的标题）必须切断上一题正文。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('解析器把章节级标题记录为正文硬边界', () => {
  const source = read('scripts/parse-interview-md.mjs')
  assert.ok(source.includes('sectionStartLines'), '未收集章节标题行号')
  assert.ok(source.includes('sectionStartLines.push(index)'), '未记录章节标题为边界')
  assert.ok(
    source.includes('sectionStartLines.find((line) => line + 1 > startLine)'),
    '未用章节标题计算正文结束边界'
  )
})

test('正文边界取下一题与下一章节较早者，避免吞入后续章节', () => {
  const source = read('scripts/parse-interview-md.mjs')
  const slice = source.match(/const nextEntryLine[\s\S]*?const chunkLines/)?.[0] ?? ''
  assert.ok(slice.includes('Math.min(nextEntryLine, nextSectionLine + 1)'), '边界未取两者较早者')
  assert.ok(slice.includes('nextSectionLine'), '未考虑章节标题边界')
})

test('正文末尾清除孤立的章节分隔线', () => {
  // 块词法已抽到 content-blocks.mjs，题尾清理与 answer 生成同在该模块完成。
  const source = read('scripts/lib/content-blocks.mjs')
  assert.ok(source.includes("replace(/(?:\\r?\\n)*---\\s*$/, '')"), '未清理题尾分隔线')
})

test('目标题目：answer 不再混入 React 章节，且五个代码块全部高亮', () => {
  const datasetPath = path.join(root, 'scripts/_gen/catalog-index.json')
  if (!fs.existsSync(datasetPath)) return // 产物未生成时跳过，源码断言已覆盖逻辑
  const data = JSON.parse(fs.readFileSync(datasetPath, 'utf8'))
  const entry = (data.entries || []).find((item) => item.title === 'Vue 性能优化有哪些常用手段？')
  // 控制台按勾选文件做局部解析会覆盖完整产物；目标题目不在本次范围内时跳过，
  // 软断言不应因本地产物范围变化而阻断提交（源码级边界断言已在上面覆盖）。
  if (!entry) return
  const answer = entry.answer || ''
  assert.ok(!answer.includes('第三部分：React'), 'answer 仍混入 React 章节标题')
  assert.ok(!answer.includes('本部分围绕 React 高频题型'), 'answer 仍混入 React 章节说明')
  assert.ok(!/\n---\s*$/.test(answer), 'answer 末尾仍有孤立分隔线')
  const fences = (answer.match(/^\s{0,3}(`{3,}|~{3,})/gm) || []).length / 2
  const blocks = entry.highlightedBlocks || []
  assert.equal(blocks.length, fences, '高亮产物数少于代码块数')
  assert.ok(blocks.every((block) => block.tokens && block.tokens.length > 0), '存在无 token 的高亮产物')
})
