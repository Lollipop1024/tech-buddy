/**
 * 业务逻辑层回归（docs/data-model.md §5 / §6 / §7）。
 * 通过 scripts/test-helpers/load-ts.mjs 现场编译 TS，验证同一份源码。
 */
import assert from 'node:assert'
import test from 'node:test'
import { loadTs } from '../scripts/test-helpers/load-ts.mjs'

const logic = loadTs(`
  export * from './src/services/logic'
  export { loadBundle } from './src/services/repository/bundle'
  export { createDefaultUserState } from './src/services/repository/state'
`)

const {
  buildCategoryTree, getBankOverview, queryBankUnits, getBankUnit, getRelatedQuiz, groupBankUnits,
  getDailyPool, buildDailyQuiz, buildSession, gradeAnswer, createAnswerRecord, getSessionScore,
  computeMastery, getRecentRecords, getWrongItems, getDueCount, getTodayRead,
  updateCheckin, buildHomeDashboard, computeOverviewStats,
  loadBundle, createDefaultUserState
} = logic

const index = loadBundle()
const config = createDefaultUserState().config

test('分类：4 个一级分类，二级按 partOrder 升序，题数统计正确', () => {
  const tree = buildCategoryTree(index)
  assert.strictEqual(tree.length, 4)
  assert.deepStrictEqual(tree.map((n) => n.category.key), ['frontend', 'backend', 'ai', 'scenario'])
  const backend = tree.find((n) => n.category.key === 'backend')
  assert.deepStrictEqual(backend.topics.map((t) => t.partOrder), [2, 3])
  assert.strictEqual(backend.unitCount, 3)
  const overview = getBankOverview(index)
  assert.strictEqual(overview.totalUnits, 4)
  assert.strictEqual(overview.totalTopics, 3)
  assert.strictEqual(overview.categoryCounts.backend, 3)
})

test('检索：分类/主题/难度/关键词过滤，父子编号分组', () => {
  assert.strictEqual(queryBankUnits(index).length, 4)
  assert.strictEqual(queryBankUnits(index, { categoryKey: 'backend' }).length, 3)
  assert.strictEqual(queryBankUnits(index, { difficulty: 'easy' }).length, 1)
  assert.strictEqual(queryBankUnits(index, { keyword: 'HashMap' }).length, 1)
  assert.ok(getBankUnit(index, 'unit-0001'))
  assert.strictEqual(getBankUnit(index, 'not-exist'), null)
  assert.strictEqual(getRelatedQuiz(index, 'unit-0004'), null)
  const groups = groupBankUnits(queryBankUnits(index, { categoryKey: 'backend' }))
  assert.strictEqual(groups.filter((g) => g.group !== null).length, 1)
})

test('每日卷：同日同配置可复现，改配置才重建；排除判断题', () => {
  assert.strictEqual(getDailyPool(index).length, 2)
  const a = buildDailyQuiz(index, config, '2026-11-12')
  const b = buildDailyQuiz(index, config, '2026-11-12', [a])
  assert.strictEqual(a, b)
  const c = buildDailyQuiz(index, { ...config, dailyQuizCount: 1 }, '2026-11-12', [a])
  assert.notStrictEqual(c, a)
  assert.strictEqual(c.quizIds.length, 1)
  assert.ok(a.quizIds.every((id) => !['unit-0003'].includes(id)))
})

test('即时会话：专项模式按题型过滤、wrong 模式只取错题、两个配置项独立', () => {
  const judge = buildSession(index, config, 'judge', {}, [], () => 0.5, 1000)
  assert.ok(judge.quizIds.every((id) => index.quizByUnitId.get(id).kind === 'judge'))
  const wrong = buildSession(index, config, 'wrong', {}, ['unit-0001'], () => 0.5, 1000)
  assert.deepStrictEqual(wrong.quizIds, ['unit-0001'])
  const free = buildSession(index, { ...config, sessionQuizCount: 2 }, 'free', {}, [], () => 0.5, 1000)
  assert.strictEqual(free.quizIds.length, 2)
  assert.strictEqual(free.filters.count, 2)
})

test('判分：集合无序比较，多选少选判错，得分四舍五入', () => {
  const single = index.quizByUnitId.get('unit-0001')
  assert.strictEqual(gradeAnswer(single, ['B']).correct, true)
  assert.strictEqual(gradeAnswer(single, ['A']).correct, false)
  const multi = index.quizByUnitId.get('unit-0002')
  assert.strictEqual(gradeAnswer(multi, ['B', 'A']).correct, true)
  assert.strictEqual(gradeAnswer(multi, ['A']).correct, false)
  const rec = createAnswerRecord(single, ['B'], 1000)
  assert.strictEqual(rec.correct, true)
  assert.strictEqual(getSessionScore({ answers: [rec, { ...rec, correct: false }] }), 50)
})

test('进度：掌握度、错题、打卡连续/断档、首页聚合完整', () => {
  const state = createDefaultUserState()
  const mastery = computeMastery(index, state)
  assert.strictEqual(mastery.length, 4)
  assert.ok(mastery.every((m) => m.percent >= 0 && m.percent <= 100))

  const withWrong = {
    ...state,
    sessions: [{
      sessionId: 's1', mode: 'free', filters: { count: 1 }, quizIds: ['unit-0001'],
      currentIndex: 1, startedAt: Date.now(),
      answers: [{ quizId: 'unit-0001', selectedKeys: ['A'], correct: false, answeredAt: Date.now() }]
    }]
  }
  assert.strictEqual(getWrongItems(index, withWrong)[0].quizId, 'unit-0001')
  assert.strictEqual(getDueCount(withWrong), 1)
  assert.strictEqual(getRecentRecords(withWrong)[0].score, 0)

  const d1 = updateCheckin(state.checkin, '2026-11-11')
  assert.strictEqual(d1.streakDays, 1)
  assert.strictEqual(updateCheckin(d1, '2026-11-11').streakDays, 1)
  assert.strictEqual(updateCheckin(d1, '2026-11-12').streakDays, 2)
  assert.strictEqual(updateCheckin(d1, '2026-11-20').streakDays, 1)

  const dash = buildHomeDashboard(index, withWrong, '2026-11-12')
  assert.strictEqual(dash.mastery.length, 4)
  assert.ok(dash.todayRead)
  assert.strictEqual(dash.overview.totalUnits, 4)
  assert.strictEqual(dash.dueCount, 1)
  assert.ok(getTodayRead(index, state))
})

test('首页派生视图 §7.1：今日进度、打卡、正确率、方向数全部来自真实状态', () => {
  const date = '2026-11-12'
  const empty = computeOverviewStats(index, createDefaultUserState(), date)
  assert.strictEqual(empty.todayDone, 0)
  assert.strictEqual(empty.todayTotal, 15)
  assert.strictEqual(empty.todayPercent, 0)
  assert.strictEqual(empty.streakDays, 0)
  assert.strictEqual(empty.totalAnswered, 0)
  assert.strictEqual(empty.accuracy, 0)
  assert.strictEqual(empty.weekTopics, 3)

  const state = {
    ...createDefaultUserState(),
    config: { ...createDefaultUserState().config, dailyQuizCount: 4 },
    checkin: { streakDays: 7, lastActiveDate: date, activeDates: [date] },
    sessions: [{
      sessionId: `daily-${date}`, mode: 'free', filters: { count: 4 },
      quizIds: ['unit-0001', 'unit-0002'], currentIndex: 2, startedAt: Date.now(),
      answers: [
        { quizId: 'unit-0001', selectedKeys: ['B'], correct: true, answeredAt: Date.now() },
        { quizId: 'unit-0002', selectedKeys: ['A'], correct: false, answeredAt: Date.now() },
        { quizId: 'unit-0003', selectedKeys: ['B'], correct: true, answeredAt: Date.now() }
      ]
    }]
  }
  const s = computeOverviewStats(index, state, date)
  assert.strictEqual(s.todayDone, 3)
  assert.strictEqual(s.todayTotal, 4)
  assert.strictEqual(s.todayPercent, 75)
  assert.strictEqual(s.streakDays, 7)
  assert.strictEqual(s.totalAnswered, 3)
  assert.strictEqual(s.accuracy, 67)
  assert.strictEqual(s.weekTopics, 3)
  assert.deepStrictEqual(buildHomeDashboard(index, state, date).stats, s)
})
