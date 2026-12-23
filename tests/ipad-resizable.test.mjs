// iPad 横屏支持契约：resizable 开启后，iPad 横屏（逻辑宽 ≥1024px）必须命中现有桌面断点。
//
// 背景：app.config.ts 未声明 resizable 时，iPad 上小程序固定竖屏手机窗口，不能旋转。
// 开启后 iPad 横屏逻辑宽度（iPad mini 1024 / Air 1180 / Pro 1194）恰好 ≥1024px，
// 直接命中项目既有 @media (min-width: 1024px) 桌面断点（AppShell 切桌面导航），
// 因此开启配置即可横屏，无需新增平板样式。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('app.config.ts 顶层声明 resizable: true', () => {
  const config = read('src/app.config.ts')
  // resizable 是 AppConfig 顶层字段（不在 window 内）：PC 端窗口可缩放，iPad 支持旋转横屏。
  // 放进 window 会被 Taro 的 WindowConfig 类型拒绝（TS2353），且微信不会识别。
  assert.match(config, /resizable:\s*true/, '缺少顶层 resizable: true，iPad 无法旋转横屏')
  const windowBlock = config.match(/window:\s*\{[\s\S]*?\n  \},/)?.[0] ?? ''
  assert.ok(!windowBlock.includes('resizable'), 'resizable 误放进 window 配置，类型与平台都不识别')
})

test('桌面断点 ≥ 1024px，与 iPad 横屏逻辑宽度对齐', () => {
  // AppShell 的桌面切换断点必须 ≥1024：横屏宽度（最低 iPad mini = 1024）才能命中。
  // 若断点写错（如 1200），iPad mini/Air 横屏将停留在手机布局。
  const shell = read('src/components/layout/AppShell.module.scss')
  const breakpoints = [...shell.matchAll(/@media \(min-width:\s*(\d+)px\)/g)].map((m) => Number(m[1]))
  assert.ok(breakpoints.includes(1024), `AppShell 缺少 1024px 断点，现有断点：${breakpoints.join(', ')}`)
  const desktop = shell.match(/@media \(min-width:\s*1024px\)[\s\S]*?\n\}/)?.[0] ?? ''
  assert.ok(desktop.includes('.mobileTabBar'), '1024 断点未隐藏手机底部 tab，横屏会出现双导航')
})

test('关键页面均有 1024px 断点，横屏时全部切换桌面布局', () => {
  const pages = [
    'src/pages/home/index.module.scss',
    'src/pages/categories/index.module.scss',
    'src/pages/category/index.module.scss',
    'src/pages/entry/index.module.scss',
    'src/pages/favorites/index.module.scss',
    'src/pages/mine/index.module.scss',
    'src/pages/login/index.module.scss',
    'src/components/knowledge/AnswerContent.module.scss'
  ]
  const missing = pages.filter((f) => !/min-width:\s*1024px/.test(read(f)))
  assert.deepEqual(missing, [], `以下页面缺少 1024px 桌面断点：${missing.join(', ')}`)
})
