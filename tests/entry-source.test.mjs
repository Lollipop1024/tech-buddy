// 条目来源展示契约测试：来源文件名清洗、兜底策略与首页/详情页呈现。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { cleanSourceLabel, entrySourceInfo } from '../src/utils/entry-source.ts'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('来源文件名清洗：去掉路径、扩展名与章节序号', () => {
  assert.equal(cleanSourceLabel('1.前端.md'), '前端')
  assert.equal(cleanSourceLabel('3.AI.md'), 'AI')
  assert.equal(cleanSourceLabel('4.场景题.md'), '场景题')
  assert.equal(cleanSourceLabel('A-Java全栈工程师面试题.md'), 'A-Java全栈工程师')
  assert.equal(cleanSourceLabel('Java-AI应用方向模拟面试题.md'), 'Java-AI应用方向模拟面试题')
  assert.equal(cleanSourceLabel('docs/1.前端.md'), '前端')
  assert.equal(cleanSourceLabel('一、并发编程.md'), '并发编程')
})

test('来源清洗不产生空标签，异常输入回退原值', () => {
  assert.equal(cleanSourceLabel(''), '')
  assert.equal(cleanSourceLabel('   '), '')
  assert.equal(cleanSourceLabel('面试题.md'), '面试题')
  assert.equal(cleanSourceLabel('.md'), '.md')
})

test('过长来源名截断，保证卡片内可读', () => {
  const long = `${'a'.repeat(40)}.md`
  const label = cleanSourceLabel(long)
  assert.ok(label.length <= 25, `来源标签未截断：${label.length}`)
  assert.ok(label.endsWith('…'))
})

test('来源信息优先取显式 source，缺失时按章节兜底', () => {
  const explicit = entrySourceInfo({ source: '1.前端.md', sectionTitle: 'Vue前端', directionId: 'frontend' })
  assert.equal(explicit.label, '前端')
  assert.equal(explicit.inferred, false)
  assert.equal(explicit.raw, '1.前端.md')

  const bySection = entrySourceInfo({ sectionTitle: 'Vue前端', directionId: 'frontend' })
  assert.equal(bySection.label, 'Vue前端')
  assert.equal(bySection.inferred, true)

  const byDirection = entrySourceInfo({ directionId: 'frontend' })
  assert.equal(byDirection.label, 'frontend')
  assert.equal(byDirection.inferred, true)

  assert.equal(entrySourceInfo(null), null)
  assert.equal(entrySourceInfo({}), null)
})

test('不同类型题目的来源都能显示', () => {
  const catalog = JSON.parse(read('src/mock/knowledge-catalog.json'))
  const entries = catalog.entries || []
  assert.ok(entries.length > 0, '种子目录无条目')
  for (const entry of entries) {
    const info = entrySourceInfo(entry)
    assert.ok(info, `条目缺少来源：${entry.title}`)
    assert.ok(info.label.length > 0, `来源标签为空：${entry.title}`)
  }
  // 覆盖多种来源文件与多种方向，确认都能取到来源
  const sources = new Set(entries.map((entry) => entry.source))
  assert.ok(sources.size >= 3, '种子目录来源种类不足，未覆盖多类型场景')
  const directions = new Set(entries.map((entry) => entry.directionId))
  assert.ok(directions.size >= 3, '种子目录方向种类不足，未覆盖多类型场景')
})

test('首页今日推荐展示来源徽标与元信息', () => {
  const home = read('src/pages/home/index.tsx')
  assert.ok(home.includes('entrySourceInfo(dailyPick)'), '今日推荐未接入来源清洗')
  assert.ok(home.includes("name='source'"), '今日推荐缺少来源图标')
  assert.ok(home.includes('dailySourceBadge'), '今日推荐缺少来源徽标')
  assert.ok(home.includes('dailySourceLabel'), '今日推荐缺少来源标签')
  assert.ok(home.includes('dailyMetaParts.join'), '今日推荐缺少章节与时长元信息')
  // 不再把原始文件名直接抛给用户
  assert.ok(!home.includes('${dailyPick.sectionTitle || \'知识点\'} · 约'), '今日推荐仍在拼接原始来源文案')
})

test('详情页来源与首页共用同一清洗逻辑', () => {
  const entry = read('src/pages/entry/index.tsx')
  assert.ok(entry.includes('entrySourceInfo(entry)'), '详情页未接入来源清洗')
  assert.ok(entry.includes('来源 {entrySource.label}'), '详情页未展示清洗后的来源')
  assert.ok(!entry.includes('来源 {entry.source}'), '详情页仍在展示原始文件名')
})

test('来源图标已生成并注册', () => {
  const icons = read('src/assets/menu-icons.ts')
  assert.ok(icons.includes("| 'source'"), '来源图标未注册语义名')
  const script = read('scripts/generate-menu-icons.mjs')
  assert.ok(script.includes('source: ['), '生成脚本缺少来源图标 path')
  const images = fs.readdirSync(path.join(root, 'src', 'assets', 'images'))
  for (const theme of ['cartoon', 'minimal', 'cool', 'ocean', 'sunset', 'fresh']) {
    for (const mode of ['light', 'dark']) {
      assert.ok(
        images.includes(`mi-source-${theme}-${mode}-active.svg`),
        `缺少来源图标 mi-source-${theme}-${mode}-active.svg`
      )
    }
  }
})
