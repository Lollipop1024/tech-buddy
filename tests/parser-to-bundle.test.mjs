/**
 * L0 端到端回归：真实题库 Markdown → parser-core 解析 → bundle-adapter 适配
 * → 合规 Bundle → replaceBundle 注入 → 下游 logic 全链路。
 *
 * 验证「换真实解析数据」与「换契约样本」等价：下游零改动即可基于真实文档工作。
 * 同时验证 skipped 分支（无答案单元）不破坏 BundleManifest 合规。
 */
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { loadTs } from '../scripts/test-helpers/load-ts.mjs'
import { markdownToBundle, buildBundle, splitContentBlocks, jobRoleToCategoryKey } from '../scripts/_gen/shared.mjs'

const m = loadTs(`
  export { validateBundle, loadBundle, replaceBundle, resetBundle } from './src/services/repository/bundle'
  export { createDefaultUserState } from './src/services/repository/state'
  export * from './src/services/logic'
`)

const {
  validateBundle, loadBundle, replaceBundle, resetBundle, createDefaultUserState,
  getBankOverview, buildCategoryTree, getDailyPool, buildDailyQuiz, gradeAnswer,
  buildHomeDashboard, computeMastery
} = m

const SAMPLE = fs.readFileSync(path.join(process.cwd(), 'fixtures', 'corpus', 'A-sample-java.md'), 'utf8')

test('适配层：jobRole → 一级分类映射', () => {
  assert.strictEqual(jobRoleToCategoryKey('Java全栈'), 'backend')
  assert.strictEqual(jobRoleToCategoryKey('前端'), 'frontend')
  assert.strictEqual(jobRoleToCategoryKey('AI智能体'), 'ai')
  assert.strictEqual(jobRoleToCategoryKey('场景设计'), 'scenario')
  assert.strictEqual(jobRoleToCategoryKey('通用'), 'backend')
})

test('适配层：正文拆分为 text/code/table 块且 order 严格递增', () => {
  const { blocks } = splitContentBlocks('段落一\n\n```java\nint x=1;\n```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |', 'u1')
  const kinds = blocks.map((b) => b.kind)
  assert.ok(kinds.includes('text'))
  assert.ok(kinds.includes('code'))
  assert.ok(kinds.includes('table'))
  let prev = -1
  for (const b of blocks) {
    assert.ok(b.order > prev)
    prev = b.order
    assert.strictEqual(b.hash.length, 14)
  }
  const table = blocks.find((b) => b.kind === 'table')
  assert.deepStrictEqual(table.rows[0], ['a', 'b'])
  assert.deepStrictEqual(table.rows[1], ['1', '2'])
  assert.strictEqual(table.hasHeader, true)
})

test('端到端：真实样例 Markdown 适配为合规 Bundle', () => {
  const { bundle, questions } = markdownToBundle(SAMPLE, { fileName: 'A-sample-java.md' })
  // 解析产出 3 道有答案题
  assert.strictEqual(questions.length, 3)
  assert.strictEqual(bundle.counts.units, 3)
  assert.strictEqual(bundle.counts.quiz, 3)
  assert.strictEqual(bundle.counts.skipped, 0)
  // 两级分类：Java 基础 / 并发编程
  assert.strictEqual(bundle.counts.topics, 2)
  assert.strictEqual(bundle.categories.length, 4)
  // 合规：通过校验闸门
  const check = validateBundle(bundle)
  assert.deepStrictEqual(check.errors, [], check.errors.join('; '))
})

test('端到端：真实 Bundle 注入后下游 logic 全部基于真实数据工作', () => {
  resetBundle()
  const { bundle } = markdownToBundle(SAMPLE, { fileName: 'A-sample-java.md' })
  const idx = replaceBundle(bundle)
  assert.strictEqual(loadBundle(), idx)
  assert.strictEqual(idx.bundle.docId, 'sample-java')

  // 分类与概览
  const overview = getBankOverview(idx)
  assert.strictEqual(overview.totalUnits, 3)
  assert.strictEqual(buildCategoryTree(idx).length, 4)

  // 区块保真：Q1 含代码块、Q2 含表格
  const q1 = idx.bankByUnitId.get(bundle.bank[0].unitId)
  assert.ok(q1.blocks.some((b) => b.kind === 'code'))
  const q2 = idx.bankByUnitId.get(bundle.bank[1].unitId)
  assert.ok(q2.blocks.some((b) => b.kind === 'table'))

  // 组卷与判分（占位题：A 为正确项直引原文）
  const state = createDefaultUserState()
  const daily = buildDailyQuiz(idx, state.config, '2026-11-12')
  assert.strictEqual(daily.quizIds.length, 3)
  const quiz = idx.quizByUnitId.get(bundle.bank[0].unitId)
  assert.strictEqual(quiz.kind, 'single')
  assert.strictEqual(gradeAnswer(quiz, ['A']).correct, true)
  assert.strictEqual(gradeAnswer(quiz, ['B']).correct, false)

  // 首页聚合与掌握度
  const dash = buildHomeDashboard(idx, state, '2026-11-12')
  assert.strictEqual(dash.overview.totalUnits, 3)
  const mastery = computeMastery(idx, state)
  assert.strictEqual(mastery.find((x) => x.categoryKey === 'backend').total, 3)
})

test('合规：无答案单元进 skipped 且不破坏 Bundle 校验（skipped.unitId 命中 bank，无 quiz 指向）', () => {
  const questions = [
    {
      id: 'x1', docId: 'd', sourceFile: 'f.md', jobRole: 'Java全栈',
      part: 'P1', partOrder: 1, section: '', title: '有答案题', content: '正文',
      answer: '答案在此', tags: ['t'], difficulty: 'easy', order: 1, type: 'qa'
    },
    {
      id: 'x2', docId: 'd', sourceFile: 'f.md', jobRole: 'Java全栈',
      part: 'P1', partOrder: 1, section: '', title: '无答案题', content: '正文2',
      answer: '', tags: ['t'], difficulty: 'medium', order: 2, type: 'knowledge'
    }
  ]
  const bundle = buildBundle({
    docId: 'd', sourceFile: 'f.md', jobRole: 'Java全栈', markdown: 'x', questions, report: {}
  })
  assert.strictEqual(bundle.counts.units, 2)
  assert.strictEqual(bundle.counts.quiz, 1) // 仅 x1 有 quiz
  assert.strictEqual(bundle.counts.skipped, 1) // x2 进 skipped
  assert.strictEqual(bundle.skipped[0].unitId, 'x2')
  const check = validateBundle(bundle)
  assert.deepStrictEqual(check.errors, [], check.errors.join('; '))
})
