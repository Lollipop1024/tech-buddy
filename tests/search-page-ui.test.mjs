// 专题索引页搜索 UI 契约：
// 1. 首页搜索入口跳过来（无关键词）时输入框自动聚焦，用户可直接打字；
// 2. 「搜索结果（N）」标题与下方列表之间留间距，不贴在一起。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const page = read('src/pages/categories/index.tsx')
const style = read('src/pages/categories/index.module.scss')

test('无关键词进入时输入框自动聚焦，带关键词进入时不抢焦点', () => {
  assert.ok(
    /const \[autoFocus, setAutoFocus\] = useState\(false\)/.test(page),
    'autoFocus 必须初始为 false —— 首次渲染就 true 时小程序 input 不触发聚焦'
  )
  assert.ok(
    /useEffect\(\(\) => \{[\s\S]*?if \(initialKeyword\) return[\s\S]*?setAutoFocus\(true\)/.test(page),
    '无关键词时应在挂载后把 autoFocus 置 true（产生 false→true 变化）'
  )
  assert.ok(page.includes('nextTick('), '应用 nextTick 等 Taro 渲染提交后再触发聚焦')
  assert.ok(/setTimeout\(\(\) => setAutoFocus\(true\), \d+\)/.test(page), '应延迟一帧再聚焦，避免变化被挂载吞掉')
  assert.ok(page.includes('focusTimerRef'), '应在卸载时清理聚焦定时器')
  const inputBlock = page.match(/<Input[\s\S]*?\/>/)?.[0] ?? ''
  assert.ok(inputBlock.includes('focus={autoFocus}'), '搜索输入框未绑定 focus 属性')
})

test('搜索结果标题与列表之间留有底部间距', () => {
  const head = style.match(/\.sectionHead \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(head.includes('padding: 14px 16px 12px'), 'sectionHead 缺少底部 padding，标题会贴住列表')
  assert.ok(
    !/padding:\s*14px 16px 0/.test(head),
    'sectionHead 仍是底部 0 padding，标题与列表会贴在一起'
  )
})

test('首页搜索入口跳转到专题页（路由支持关键词透传）', () => {
  const home = read('src/pages/home/index.tsx')
  assert.ok(home.includes('goCategories'), '首页缺少跳转专题页入口')
  const router = read('src/router/index.ts')
  assert.match(router, /goCategories\([^)]*keyword/, 'goCategories 应支持 keyword 参数')
})
