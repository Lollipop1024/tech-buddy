/**
 * 端到端闭环回归：模拟「真实 Bundle 上传替换契约样本」。
 *
 * 验证目标（对应 docs/data-model.md §10 追溯矩阵与「换真实数据不返工」承诺）：
 * 1. replaceBundle 的校验闸门放行合法新 Bundle；
 * 2. 索引重建后，分类/检索/组卷/判分/首页聚合全部基于新数据，下游零改动；
 * 3. 非法 Bundle 被拒且不污染已有缓存；
 * 4. resetBundle 可回到契约样本，验证数据源可回退。
 *
 * 说明：独立解析器（L0）尚未实现，因此这里用「第二份内容完全不同的合法 Bundle」
 * 代表真实产物；两者共用 validateBundle 契约，故该结论对真实 Bundle 同样成立。
 */
import assert from 'node:assert'
import test from 'node:test'
import { loadTs } from '../scripts/test-helpers/load-ts.mjs'

const m = loadTs(`
  export { validateBundle, loadBundle, replaceBundle, resetBundle } from './src/services/repository/bundle'
  export { BUNDLE_SAMPLE } from './src/mock/bundle-sample'
  export { createDefaultUserState } from './src/services/repository/state'
  export * from './src/services/logic'
`)

const {
  validateBundle, loadBundle, replaceBundle, resetBundle, BUNDLE_SAMPLE, createDefaultUserState,
  getBankOverview, buildCategoryTree, queryBankUnits, getBankUnit, getRelatedQuiz,
  getDailyPool, buildDailyQuiz, gradeAnswer, buildHomeDashboard, computeMastery
} = m

const HASH = 'f'.repeat(64)

/**
 * 构造一份与契约样本内容完全不同的「真实」Bundle。
 * 覆盖：不同的 docId / 分类分布 / 题目 / 答案 / 正确项，且自身通过全部校验规则。
 * @returns 合法 Bundle 对象
 */
function buildRealisticBundle() {
  return {
    schemaVersion: '1.0.0',
    docId: 'spring-interview-2026',
    sourceFile: 'B-Spring面试题.md',
    sourceHash: HASH,
    parserVersion: '1.1.0',
    generatedAt: '2026-11-12T10:30:00.000Z',
    mediaBase: 'media/',
    counts: { units: 2, quiz: 2, skipped: 0, dropped: 0, media: 0, topics: 2 },
    categories: [
      { key: 'frontend', name: '前端', order: 1 },
      { key: 'backend', name: '后端', order: 2 },
      { key: 'ai', name: 'AI', order: 3 },
      { key: 'scenario', name: '场景题', order: 4 }
    ],
    topics: [
      { id: 'topic:spring:ioc', name: 'Spring IoC', categoryKey: 'backend', partOrder: 1, docId: 'spring-interview-2026' },
      { id: 'topic:spring:vue', name: 'Vue前端', categoryKey: 'frontend', partOrder: 2, docId: 'spring-interview-2026' }
    ],
    media: [],
    bank: [
      {
        unitId: 'swap-0001', docId: 'spring-interview-2026',
        topicId: 'topic:spring:ioc', categoryKey: 'backend', order: 7, group: null,
        title: 'Spring IoC 容器的作用？', stem: 'Spring IoC 容器的作用？',
        answer: '负责对象的创建、依赖注入与生命周期管理。',
        analysis: 'Bean 默认是单例作用域。',
        difficulty: 'easy', tags: ['Spring'], sourceHash: HASH,
        sourceRange: { startLine: 100, endLine: 120 },
        blocks: [
          {
            blockId: 'swap-0001-b0', kind: 'text', order: 0,
            raw: '控制反转把对象创建权交给容器。', hash: HASH,
            text: '控制反转把对象创建权交给容器。'
          }
        ]
      },
      {
        unitId: 'swap-0002', docId: 'spring-interview-2026',
        topicId: 'topic:spring:vue', categoryKey: 'frontend', order: 8, group: null,
        title: 'Vue 响应式原理？', stem: 'Vue 响应式原理？',
        answer: 'Vue3 使用 Proxy 实现响应式。',
        analysis: '依赖收集在 effect 中完成。',
        difficulty: 'medium', tags: ['Vue'], sourceHash: HASH,
        sourceRange: { startLine: 121, endLine: 150 },
        blocks: []
      }
    ],
    quiz: [
      {
        id: 'swap-0001', unitId: 'swap-0001',
        topicId: 'topic:spring:ioc', categoryKey: 'backend', kind: 'single',
        stem: '关于 Spring IoC，下列说法正确的是？',
        options: [
          { key: 'A', text: '需要手动 new 每一个对象', origin: 'llm', sourceRef: null },
          { key: 'B', text: '负责对象的创建、依赖注入与生命周期管理。', origin: 'source', sourceRef: 'answer:0' },
          { key: 'C', text: '只能管理原型作用域的 Bean', origin: 'llm', sourceRef: null }
        ],
        answerKeys: ['B'],
        difficulty: 'easy', tags: ['Spring'],
        generation: {
          method: 'llm', model: 'skill:quiz-generator@2', promptVersion: 'quiz-v2',
          seed: null, typeReason: '答案为单一结论句，可逐字摘录',
          distractorStrategy: ['反向'], confidence: 'high'
        }
      },
      {
        id: 'swap-0002', unitId: 'swap-0002',
        topicId: 'topic:spring:vue', categoryKey: 'frontend', kind: 'single',
        stem: 'Vue3 响应式基于什么实现？',
        options: [
          { key: 'A', text: 'Vue3 使用 Proxy 实现响应式。', origin: 'source', sourceRef: 'answer:0' },
          { key: 'B', text: 'Object.defineProperty', origin: 'llm', sourceRef: null }
        ],
        answerKeys: ['A'],
        difficulty: 'medium', tags: ['Vue'],
        generation: {
          method: 'llm', model: 'skill:quiz-generator@2', promptVersion: 'quiz-v2',
          seed: null, typeReason: '唯一确定结论',
          distractorStrategy: ['同源概念'], confidence: 'high'
        }
      }
    ],
    skipped: []
  }
}

test('闭环：契约样本是初始数据源', () => {
  resetBundle()
  const idx = loadBundle()
  assert.strictEqual(idx.bundle.docId, BUNDLE_SAMPLE.docId)
  assert.strictEqual(getBankOverview(idx).totalUnits, 4)
})

test('闭环：新 Bundle 通过同一套校验闸门，且字段与样本完全不同', () => {
  const next = buildRealisticBundle()
  const check = validateBundle(next)
  assert.deepStrictEqual(check.errors, [], check.errors.join('; '))
  assert.notStrictEqual(next.docId, BUNDLE_SAMPLE.docId)
  assert.notStrictEqual(next.bank[0].unitId, BUNDLE_SAMPLE.bank[0].unitId)
  // 用稳定内容差异断言：正确答案键只是 A/B/C 标签，可能与样本巧合相同
  assert.notStrictEqual(next.quiz[0].stem, BUNDLE_SAMPLE.quiz[0].stem)
  assert.notStrictEqual(
    next.quiz[0].options.find((o) => o.origin === 'source').text,
    BUNDLE_SAMPLE.quiz[0].options.find((o) => o.origin === 'source').text
  )
})

test('闭环：replaceBundle 后所有下游逻辑自动基于新数据，零代码改动', () => {
  resetBundle()
  const next = buildRealisticBundle()
  const idx = replaceBundle(next)
  assert.strictEqual(loadBundle(), idx, 'loadBundle 应返回新索引')

  // 分类与概览
  assert.strictEqual(idx.bundle.docId, 'spring-interview-2026')
  const overview = getBankOverview(idx)
  assert.strictEqual(overview.totalUnits, 2)
  assert.strictEqual(overview.totalTopics, 2)
  assert.strictEqual(overview.categoryCounts.frontend, 1)
  assert.strictEqual(overview.categoryCounts.backend, 1)
  assert.strictEqual(buildCategoryTree(idx).length, 4)

  // 检索与详情
  assert.strictEqual(queryBankUnits(idx).length, 2)
  assert.strictEqual(queryBankUnits(idx, { keyword: 'Spring' }).length, 1)
  assert.strictEqual(queryBankUnits(idx, { categoryKey: 'frontend' })[0].unitId, 'swap-0002')
  assert.strictEqual(getBankUnit(idx, 'unit-0001'), null, '旧数据不应残留')
  assert.ok(getRelatedQuiz(idx, 'swap-0001'))

  // 组卷与判分
  assert.strictEqual(getDailyPool(idx).length, 2)
  const state = createDefaultUserState()
  const daily = buildDailyQuiz(idx, state.config, '2026-11-12')
  assert.deepStrictEqual([...daily.quizIds].sort(), ['swap-0001', 'swap-0002'])
  const quiz = idx.quizByUnitId.get('swap-0001')
  assert.strictEqual(gradeAnswer(quiz, ['B']).correct, true)
  assert.strictEqual(gradeAnswer(quiz, ['A']).correct, false)

  // 首页聚合
  const dash = buildHomeDashboard(idx, state, '2026-11-12')
  assert.strictEqual(dash.overview.totalUnits, 2)
  assert.strictEqual(dash.todayRead.unitId, 'swap-0001')
  const mastery = computeMastery(idx, state)
  assert.strictEqual(mastery.find((x) => x.categoryKey === 'frontend').total, 1)
  assert.strictEqual(mastery.find((x) => x.categoryKey === 'backend').total, 1)
})

test('闭环：非法 Bundle 被拒，且不破坏已加载的合法索引', () => {
  resetBundle()
  const good = replaceBundle(buildRealisticBundle())
  const broken = buildRealisticBundle()
  broken.quiz[0].answerKeys = ['Z']
  assert.throws(() => replaceBundle(broken), /rejected/)
  assert.strictEqual(loadBundle(), good, '拒绝后缓存必须保持不变')
  assert.strictEqual(loadBundle().bundle.docId, 'spring-interview-2026')
})

test('闭环：resetBundle 可回退到契约样本，数据源可切换', () => {
  replaceBundle(buildRealisticBundle())
  resetBundle()
  const idx = loadBundle()
  assert.strictEqual(idx.bundle.docId, BUNDLE_SAMPLE.docId)
  assert.strictEqual(getBankOverview(idx).totalUnits, 4)
})
