// 每日问候契约测试：本地池确定性、数据源开关、当天缓存与失败负缓存。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('数据源开关与缓存键集中配置', () => {
  const config = read('src/config/greeting.ts')
  assert.ok(config.includes("export type GreetingSource = 'local' | 'remote'"), '缺少数据源类型')
  assert.ok(config.includes("export const GREETING_SOURCE: GreetingSource = 'local'"), '默认应为本地池')
  assert.ok(config.includes("export const GREETING_STORAGE_KEY = 'app:daily-greeting'"), '缓存键缺失')
  assert.ok(config.includes("export const GREETING_CLOUD_ACTION = 'getDailyGreeting'"), '远端 action 未预留')
})

test('本地语句池与时段称呼保证内容可控', () => {
  const pool = read('src/mock/daily-greetings.ts')
  const service = read('src/services/greeting.ts')
  assert.ok(pool.includes('export const DAILY_GREETINGS: readonly string[]'), '语句池类型缺失')
  const lines = pool.split('\n').filter((line) => /^\s*'[^']+',?$/.test(line))
  assert.ok(lines.length >= 30, `语句池仅 ${lines.length} 条，不足以按日期轮换`)
  assert.ok(service.includes('function salutationForHour'), '缺少按时段变化的称呼')
  assert.ok(service.includes('function pickLocalGreeting'), '缺少确定性选句')
  assert.ok(!service.includes('Math.random'), '问候语不得随机跳变')
})

test('当天缓存命中不请求，远端失败回退并负缓存', () => {
  const service = read('src/services/greeting.ts')
  assert.ok(service.includes('if (cached && cached.date === dateKey)'), '当天缓存未命中直接返回')
  assert.ok(service.includes("GREETING_SOURCE === 'remote'"), '未接入数据源开关')
  assert.ok(service.includes('callCloud<RemoteGreeting>(GREETING_CLOUD_ACTION)'), '远端未走云函数代理')
  assert.ok(
    service.includes("copyVersion: GREETING_COPY_VERSION"),
    '本地回退未写入文案版本，措辞更新后旧缓存会继续命中'
  )
  assert.ok(
    service.includes("writeCache({ date: dateKey, phrase, from: 'local', fetchedAt: now, copyVersion: GREETING_COPY_VERSION })"),
    '本地回退未写入当天缓存，可能导致反复请求'
  )
  assert.ok(!service.includes('https://'), '前端不得直连第三方域名')
})

test('缓存只存语句，称呼按当前时段拼接', () => {
  const service = read('src/services/greeting.ts')
  assert.ok(service.includes('function composeText'), '缺少称呼与语句的拼接函数')
  assert.ok(service.includes('interface GreetingCache'), '缺少缓存结构')
  assert.ok(service.includes('phrase: string'), '缓存结构未改为语句字段')
  assert.ok(service.includes('copyVersion: number'), '缓存结构缺少文案版本')
  assert.ok(service.includes('value.copyVersion !== GREETING_COPY_VERSION'), '旧版本缓存未失效')
  assert.ok(
    service.includes('return { date: dateKey, text: composeText(now, cached.phrase), from: cached.from }'),
    '缓存命中时未按当前时段重算称呼'
  )
  assert.ok(service.includes('export function greetingSlot'), '缺少时段级刷新键')
  const hook = read('src/hooks/useDailyGreeting.ts')
  assert.ok(hook.includes('loadedSlot.current === slot'), 'Hook 未按日期加时段拦截重复加载')
  assert.ok(!hook.includes('loadedDate'), 'Hook 仍按天拦截，跨时段不会更新称呼')
})

test('页面级 Hook 跨时段刷新，同一时段不重复加载', () => {
  const hook = read('src/hooks/useDailyGreeting.ts')
  assert.ok(hook.includes('useDidShow'), '缺少回到前台时的刷新入口')
  const home = read('src/pages/home/index.tsx')
  assert.ok(home.includes('useDailyGreeting()'), '首页未接入问候 Hook')
  assert.ok(home.includes('greeting?.text'), '首页未展示问候文案')
})
