// 首页内容派生契约测试：今日推荐确定性、展示文案来源与回头看看边界。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('今日推荐选条为纯函数且结果稳定，不解析答案正文', () => {
  const content = read('src/utils/daily-content.ts')
  for (const fn of ['export function pickDailyEntry', 'export function pickReviewEntries']) {
    assert.ok(content.includes(fn), `缺少 ${fn}`)
  }
  assert.ok(content.includes('unread.length > 0 ? unread : catalog.entries'), '推荐应优先未读条目')
  assert.ok(content.includes('hashString(`${dateKey}#${offset}`)'), '选条未按日期与 offset 稳定哈希')
  assert.ok(!content.includes('Math.random'), '推荐不得随机跳变')
  assert.ok(!content.includes('entry.answer'), '选条工具不得读取答案正文')
  assert.ok(!content.includes('extractDailyPoint'), '旧的答案提取逻辑应已移除')
})

test('答案前缀与 Markdown 表格不会进入推荐卡', () => {
  const service = read('src/services/knowledge.ts')
  assert.ok(service.includes('/^答案[：:]/.test(raw)'), '摘要清洗未过滤答案前缀')
  assert.ok(service.includes('表格分隔行'), '摘要清洗未处理表格语法')
  const style = read('src/pages/home/index.module.scss')
  assert.ok(style.includes('-webkit-line-clamp: 2'), '推荐文案缺少行数限制')
})

test('回头看看只取 30 天前读过且未收藏的条目', () => {
  const content = read('src/utils/daily-content.ts')
  assert.ok(content.includes('const REVIEW_WINDOW_MS = 30 * 24 * 60 * 60 * 1000'), '回顾窗口不是 30 天')
  // 收藏口径为解析后的条目集合：条目 ID 漂移后只按 ID 判断会误判未收藏。
  assert.ok(content.includes('!favoriteIds.has(item.entryId)'), '已收藏条目应排除')
  assert.ok(content.includes('limit = 3'), '回顾条数上限缺失')
})

test('首页接入推荐与回顾，「换一篇」只改变 offset', () => {
  const home = read('src/pages/home/index.tsx')
  assert.ok(home.includes('pickDailyEntry(catalog, history, dateKey, shuffleOffset)'), '首页未接入今日推荐')
  assert.ok(home.includes('dailyPoint = dailyPick ? displayTitle(dailyPick.title) :'), '主文案应为题目标题')
  assert.ok(home.includes('dailySummary = dailyPick ? displaySummary(dailyPick) :'), '副文案应走摘要清洗')
  assert.ok(!home.includes('extractDailyPoint'), '首页不得再直接提取答案正文')
  assert.ok(home.includes('pickReviewEntries(catalog, history, favoriteEntries, now)'), '首页未接入回头看看')
  assert.ok(home.includes('setShuffleOffset((current) => current + 1)'), '换一篇未递增 offset')
  assert.ok(!home.includes('recentEntries'), '首页不应再列最近更新条目')
})

test('最近更新入口直达专题页时间视图，历史入口直达 history tab', () => {
  const router = read('src/router/index.ts')
  const categories = read('src/pages/categories/index.tsx')
  assert.ok(router.includes("if (mode === 'updated') params.push('mode=updated')"), '路由未携带时间视图参数')
  assert.ok(router.includes("const query = tab === 'history' ? '?tab=history' : ''"), '历史入口未携带 tab')
  assert.ok(categories.includes("initialMode === 'updated' ? 'updated' : 'section'"), '专题页未消费 mode')
})
