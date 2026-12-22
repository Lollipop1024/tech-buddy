// 阅读日历契约测试：本地时区日期键、schema 迁移、容量裁剪与清空语义。
// 沿用仓库既有风格，以源码/文档文本断言守住跨文件约定，避免运行时依赖 Taro。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('领域类型拆分用户态版本并声明按日计数', () => {
  const types = read('src/types/knowledge.ts')
  assert.ok(types.includes("export const USER_STATE_SCHEMA_VERSION = '1.2.0'"), '用户态版本未独立升级')
  assert.ok(types.includes('dailyReads: Record<string, number>'), '用户态缺少 dailyReads')
  assert.ok(types.includes('回答「哪天读过、读了多少次」'), '未说明 dailyReads 与 history 的分工')
})

test('目录版本保持 1.0.0，避免旧目录被判为不兼容', () => {
  const service = read('src/services/knowledge.ts')
  assert.ok(service.includes("export const CATALOG_SCHEMA_VERSION = '1.0.0'"), '目录版本被误改')
  assert.ok(service.includes('USER_STATE_SCHEMA_VERSION'), '用户态未使用独立版本')
})

test('服务层一次性迁移、写入裁剪与清空日历', () => {
  const service = read('src/services/knowledge.ts')
  assert.ok(service.includes('migrateDailyReadsFromHistory(history)'), '旧版未从 history 回填')
  assert.ok(service.includes('normalizeDailyReads(state.dailyReads)'), '写入前未校验日历数据')
  assert.ok(service.includes('const dayKey = localDateKey(now)'), '阅读事件未按本地日期累计')
  assert.ok(
    /clearHistory[\s\S]*?dailyReads: \{\}/.test(service),
    '清空历史时未同步清空日历'
  )
})

test('日历工具只用本地时区，且提供完整派生函数', () => {
  const calendar = read('src/utils/reading-calendar.ts')
  assert.ok(!/\.toISOString\(/.test(calendar), '禁止用 UTC 日期键')
  assert.ok(calendar.includes('getFullYear()') && calendar.includes('getMonth()'), '未使用本地日期字段')
  for (const fn of [
    'export function localDateKey',
    'export function formatDateLabel',
    'export function buildRecentDays',
    'export function buildMonthDays',
    'export function calcStreak',
    'export function countActiveDays',
    'export function normalizeDailyReads',
    'export function migrateDailyReadsFromHistory'
  ]) {
    assert.ok(calendar.includes(fn), `日历工具缺少 ${fn}`)
  }
  assert.ok(calendar.includes('export const MAX_DAILY_READ_DAYS = 180'), '日历容量上限缺失')
})

test('首页与我的页共用同一日历组件', () => {
  const home = read('src/pages/home/index.tsx')
  const mine = read('src/pages/mine/index.tsx')
  const component = read('src/components/knowledge/ReadingCalendar.tsx')
  assert.ok(home.includes("<ReadingCalendar days={recentDays} variant='compact' />"), '首页缺少 14 天摘要')
  assert.ok(mine.includes("<ReadingCalendar days={monthDays} variant='month' />"), '我的页缺少整月视图')
  assert.ok(component.includes("variant = 'compact'"), '日历组件缺少默认摘要模式')
})

test('日历视觉契约：离散热力、周末标识与状态语义均由令牌表达', () => {
  const component = read('src/components/knowledge/ReadingCalendar.tsx')
  const styles = read('src/components/knowledge/ReadingCalendar.module.scss')

  for (const name of ['heat0', 'heat1', 'heat2', 'heat3']) {
    assert.ok(styles.includes(`.${name}`), `日历样式缺少 ${name} 档位`)
  }
  for (const token of ['--heat-1', '--heat-2', '--heat-3']) {
    assert.ok(styles.includes(`var(${token})`), `日历未消费 ${token}`)
  }
  assert.ok(!component.includes('opacity:'), '不应再用透明度表达阅读强度')
  assert.ok(component.includes('isFuture'), '未来日期未与未阅读日期区分')
  assert.ok(component.includes('isWeekend'), '整月视图缺少周末标识')
  assert.ok(component.includes('styles.legend'), '整月视图缺少热力图例')
  assert.ok(styles.includes('prefers-reduced-motion'), '缺少减弱动效适配')
  assert.ok(styles.includes('font-variant-numeric: tabular-nums'), '日期未使用等宽数字')
})

test('文档说明版本迁移、时区口径与清空行为', () => {
  const dataModel = read('docs/data-model.md')
  assert.ok(dataModel.includes('dailyReads'), '数据模型未登记日历字段')
  assert.ok(dataModel.includes('本地日期') && dataModel.includes('toISOString'), '未说明时区口径')
  assert.ok(dataModel.includes('一次性回填'), '未说明迁移只做一次')
  assert.ok(dataModel.includes('同时清空 `history`、全部 `readingRecords` 与 `dailyReads`'), '未同步清空说明')
})
