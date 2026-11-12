import assert from 'node:assert'
import test from 'node:test'
import { parseDocument } from '../scripts/parser-core.mjs'

test('CLI 基线：识别标题级编号题', () => {
  const md = '# 第一部分\n## 1. 什么是 JVM？\n## 2. 垃圾回收原理？\n'
  const { questions, report } = parseDocument(md, { fileName: 'A-test.md' })
  assert.strictEqual(questions.length, 2)
  assert.strictEqual(report.questionCount, 2)
  assert.strictEqual(questions[0].docId, 'test')
  assert.strictEqual(questions[0].type, 'qa')
})

test('CLI 基线：无题文档降级为 knowledge，不丢内容且不标记 skipped', () => {
  const md = '# 只是个说明\n没有题目。\n'
  const { questions, report } = parseDocument(md, { fileName: 'A-note.md' })
  assert.strictEqual(questions.length, 1)
  assert.strictEqual(questions[0].type, 'knowledge')
  assert.ok(questions[0].content.includes('没有题目'))
  assert.strictEqual(report.skipped, false)
  assert.ok(report.warnings.some((w) => w.includes('降级')))
})
