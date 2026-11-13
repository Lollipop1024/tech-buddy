/**
 * L1 题生成 Skill（形态 C）回归：
 * 占位 Bundle → enhanceBundleQuizzes → 自检 + validateBundle 通过 → 干扰项真实且非占位。
 */
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { loadTs } from '../scripts/test-helpers/load-ts.mjs'
import {
  markdownToBundle,
  enhanceBundleQuizzes,
  selfCheck,
  buildDistractors,
  validateBundle as validateBundleShared,
  validateExportBundle
} from '../scripts/_gen/shared.mjs'

const m = loadTs(`
  export { validateBundle } from './src/services/repository/bundle'
`)
const { validateBundle } = m

const SAMPLE = fs.readFileSync(path.join(process.cwd(), 'fixtures', 'corpus', 'A-sample-java.md'), 'utf8')

test('L1：占位题被规则版替换，不再含 placeholder 标记', () => {
  const { bundle } = markdownToBundle(SAMPLE, { fileName: 'A-sample-java.md' })
  assert.ok(bundle.quiz.every((q) => q.generation.method === 'placeholder'))
  const out = enhanceBundleQuizzes(bundle)
  assert.strictEqual(out.counts.quiz, 3)
  assert.ok(out.quiz.every((q) => q.generation.method === 'rule-based'))
})

test('L1：增强后通过校验闸门与自检，且为合规 Bundle', () => {
  const { bundle } = markdownToBundle(SAMPLE, { fileName: 'A-sample-java.md' })
  const out = enhanceBundleQuizzes(bundle)
  assert.deepStrictEqual(selfCheck(out), [])
  assert.deepStrictEqual(validateBundle(out).errors, [], validateBundle(out).errors.join('; '))
})

test('导出闸门：解析产物（占位题）L2 通过但导出被拒；②生成后放行', () => {
  const { bundle } = markdownToBundle(SAMPLE, { fileName: 'A-sample-java.md' })
  // 解析产物是合法中间态：L2 契约校验仍通过（既有契约不变）
  assert.deepStrictEqual(validateBundleShared(bundle).errors, [], '解析产物应通过 L2')
  const blocked = validateExportBundle(bundle)
  assert.strictEqual(blocked.valid, false)
  assert.ok(blocked.errors.some((e) => e.includes('占位题') && e.includes('禁止导出')))
  // 执行②生成练习题后，闸门放行
  const out = enhanceBundleQuizzes(bundle)
  const passed = validateExportBundle(out)
  assert.deepStrictEqual(passed.errors, [], passed.errors.join('; '))
  assert.strictEqual(passed.valid, true)
})

test('L1：正确项直引原文、干扰项真实且不与正确项同义、选项不重复', () => {
  const { bundle } = markdownToBundle(SAMPLE, { fileName: 'A-sample-java.md' })
  const out = enhanceBundleQuizzes(bundle)
  for (const q of out.quiz) {
    const correct = q.options.find((o) => o.key === q.answerKeys[0])
    // 正确项逐字来自 answer/analysis
    assert.strictEqual(correct.origin, 'source')
    assert.ok(correct.text.length > 0)
    // 干扰项非占位文本
    for (const o of q.options) {
      if (o.key !== q.answerKeys[0]) {
        assert.notStrictEqual(o.text, '（干扰项待 AI 生成，见 Skill 形态 C）')
        assert.notStrictEqual(o.text, correct.text)
      }
    }
    // 选项文本唯一
    const texts = q.options.map((o) => o.text)
    assert.strictEqual(new Set(texts).size, texts.length)
  }
})

test('L1：干扰项不足时按固定兜底补齐，且不与已选项重复', () => {
  // 仅一个答案的分组 → 3 个干扰项需 2 个兜底
  const unit = { unitId: 'u1', answer: '唯一答案句', categoryKey: 'backend', title: 't', stem: 't', difficulty: 'easy', tags: [] }
  const distractors = buildDistractors(unit, [], 3)
  assert.strictEqual(distractors.length, 3)
  assert.ok(!distractors.includes('唯一答案句'))
  assert.strictEqual(new Set(distractors).size, 3)
})
