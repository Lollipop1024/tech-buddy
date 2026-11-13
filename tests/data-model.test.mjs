/**
 * 数据模型契约回归（docs/data-model.md v1.0）。
 * 通过 scripts/test-helpers/load-ts.mjs 现场编译 TS，验证同一份源码，避免测试逻辑重复。
 */
import assert from 'node:assert'
import test from 'node:test'
import { loadTs } from '../scripts/test-helpers/load-ts.mjs'

const model = loadTs(`
  export { validateBundle, buildIndex, loadBundle, QUIZ_COUNT_MIN, QUIZ_COUNT_MAX } from './src/services/repository/bundle'
  export { BUNDLE_SAMPLE } from './src/mock/bundle-sample'
`)

const state = loadTs(`
  export {
    createDefaultUserState, normalizeUserState, isValidConfig,
    USER_STATE_VERSION, MAX_SESSIONS
  } from './src/services/repository/state'
`)

const { validateBundle, buildIndex, loadBundle, BUNDLE_SAMPLE } = model

/** 深拷贝样本，便于逐项破坏约束 */
const clone = () => JSON.parse(JSON.stringify(BUNDLE_SAMPLE))

test('契约：样本通过全部校验规则（唯一/引用/保真/题型/媒体/计数）', () => {
  const r = validateBundle(BUNDLE_SAMPLE)
  assert.deepStrictEqual(r.errors, [], r.errors.join('; '))
  assert.strictEqual(r.valid, true)
})

test('契约：loadBundle 闸门放行样本，且索引可 O(1) 查询', () => {
  const idx = loadBundle()
  assert.strictEqual(idx.bankByUnitId.size, BUNDLE_SAMPLE.bank.length)
  assert.strictEqual(idx.quizByUnitId.size, BUNDLE_SAMPLE.quiz.length)
  assert.strictEqual(idx.mediaByAssetId.size, BUNDLE_SAMPLE.media.length)
  assert.ok(idx.bankByUnitId.get('unit-0001'))
  assert.strictEqual(idx.bankByTopicId.get('topic:java-fullstack-interview:concurrency').length, 2)
  assert.strictEqual(idx.quizByCategoryKey.get('backend').length, 3)
})

test('契约：判断题按 §4.4 例外放行（正确/错误标签 + sourceRef + analysis 含原文结论）', () => {
  const judge = BUNDLE_SAMPLE.quiz.find((q) => q.kind === 'judge')
  assert.ok(judge)
  assert.deepStrictEqual(judge.options.map((o) => o.text), ['正确', '错误'])
  assert.ok(judge.options.find((o) => o.key === judge.answerKeys[0]).sourceRef)
  assert.strictEqual(validateBundle(BUNDLE_SAMPLE).valid, true)
})

test('契约：判断题缺少 sourceRef 或 analysis 不含原文结论时拒绝', () => {
  const noRef = clone()
  noRef.quiz.find((q) => q.kind === 'judge').options[1].sourceRef = null
  assert.strictEqual(validateBundle(noRef).valid, false)

  const badAnalysis = clone()
  badAnalysis.quiz.find((q) => q.kind === 'judge').analysis = '与原文无关的臆造结论'
  assert.strictEqual(validateBundle(badAnalysis).valid, false)
})

test('契约：唯一性、外键、保真、题型、计数被逐项拦截', () => {
  const dupUnit = clone()
  dupUnit.bank[1].unitId = dupUnit.bank[0].unitId
  assert.strictEqual(validateBundle(dupUnit).valid, false)

  const badTopic = clone()
  badTopic.bank[0].topicId = 'topic:not-exist'
  assert.strictEqual(validateBundle(badTopic).valid, false)

  const badAsset = clone()
  badAsset.bank[0].blocks.find((b) => b.kind === 'image').assetId = 'missing'
  assert.strictEqual(validateBundle(badAsset).valid, false)

  const badSource = clone()
  badSource.quiz[0].options[1].text = '改写过的非原文结论'
  assert.strictEqual(validateBundle(badSource).valid, false)

  const badMulti = clone()
  badMulti.quiz[1].answerKeys = ['A']
  assert.strictEqual(validateBundle(badMulti).valid, false)

  const badCount = clone()
  badCount.counts.units = 999
  assert.strictEqual(validateBundle(badCount).valid, false)

  const badAnswerKey = clone()
  badAnswerKey.quiz[0].answerKeys = ['Z']
  assert.strictEqual(validateBundle(badAnswerKey).valid, false)
})

test('契约：非对象输入与脏数据不抛异常，返回明确错误', () => {
  for (const v of [null, undefined, 1, 'x', []]) {
    assert.strictEqual(validateBundle(v).valid, false)
  }
})

test('用户态：默认值、版本协商、脏数据回退、配置范围', () => {
  assert.strictEqual(state.createDefaultUserState().config.dailyQuizCount, 15)
  assert.strictEqual(state.createDefaultUserState().config.sessionQuizCount, 10)
  assert.strictEqual(state.normalizeUserState(null).config.dailyFixed, true)
  assert.strictEqual(state.normalizeUserState({ schemaVersion: '0.9.0' }).config.dailyQuizCount, 15)
  assert.strictEqual(state.isValidConfig({ dailyQuizCount: 0, sessionQuizCount: 10, dailyFixed: true, updatedAt: 0 }), false)
  assert.strictEqual(state.isValidConfig({ dailyQuizCount: 61, sessionQuizCount: 10, dailyFixed: true, updatedAt: 0 }), false)
  assert.strictEqual(state.isValidConfig({ dailyQuizCount: 15, sessionQuizCount: 10, dailyFixed: true, updatedAt: 0 }), true)
  assert.strictEqual(state.USER_STATE_VERSION, '1.0.0')
  assert.strictEqual(state.MAX_SESSIONS, 50)
})

test('索引：buildIndex 为纯函数，不改动原 Bundle', () => {
  const snapshot = JSON.stringify(BUNDLE_SAMPLE)
  buildIndex(BUNDLE_SAMPLE)
  assert.strictEqual(JSON.stringify(BUNDLE_SAMPLE), snapshot)
})
