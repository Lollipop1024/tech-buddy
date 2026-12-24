// 大屏/横屏支持契约：真机平板横屏必须命中桌面布局（顶部导航 + 1180px 容器 + 详情页双栏）。
//
// 背景：微信小程序真机（安卓/鸿蒙平板与部分 iPad 横屏）WebView 的 CSS 视口宽度与
// `windowWidth` 不一致，横屏时常按 768px 等基准计算，`@media (min-width: 960px)`
// 永不命中，导致纯媒体查询方案在真机上停留在手机单栏布局。
// 现改为双轨：useViewportClass 用 Taro.getWindowInfo().windowWidth 在页面级根节点
// 挂 `vp-medium` / `vp-wide`，由 responsive.scss 的 `:global(.vp-wide)` 后代命中；
// `@media` 仅保留作 H5 与首帧兜底。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import {
  MEDIUM_MIN_WIDTH,
  SPLIT_RATIO_THRESHOLD,
  WIDE_MIN_WIDTH,
  buildViewportDiagnostics,
  resolveViewportClass
} from '../src/utils/viewport.ts'

const root = process.cwd()
const read = (rel) => readFileSync(join(root, rel), 'utf8')

test('app.config.ts 顶层 resizable + window.pageOrientation 覆盖 iPad 与安卓平板旋转', () => {
  const config = read('src/app.config.ts')
  // resizable 是 AppConfig 顶层字段（不在 window 内）：PC 端窗口可缩放，iPad 支持旋转横屏。
  // 放进 window 会被 Taro 的 WindowConfig 类型拒绝（TS2353），且微信不会识别。
  assert.match(config, /resizable:\s*true/, '缺少顶层 resizable: true，iPad 无法旋转横屏')
  const windowBlock = config.match(/window:\s*\{[\s\S]*?\n  \},/)?.[0] ?? ''
  // 剥离注释行后再检查，避免注释中提及 resizable 造成误报。
  const windowCode = windowBlock.replace(/\/\/.*$/gm, '')
  assert.ok(!windowCode.includes('resizable'), 'resizable 误放进 window 配置，类型与平台都不识别')
  // resizable 仅对 iPad 生效；安卓/鸿蒙平板旋转必须靠 window.pageOrientation: 'auto'。
  assert.ok(
    windowBlock.includes("pageOrientation: 'auto'"),
    'window 缺少 pageOrientation: auto，安卓平板（如 KJR-W09）无法旋转到横屏'
  )
})

test('resolveViewportClass 按真实 windowWidth 输出累进 class', () => {
  assert.equal(WIDE_MIN_WIDTH, 960)
  assert.equal(MEDIUM_MIN_WIDTH, 640)
  // 手机竖屏（375~639）、平板竖屏（600~768）与手机横屏（≤932）均不命中桌面双栏。
  assert.equal(resolveViewportClass(375), 'vp-narrow')
  assert.equal(resolveViewportClass(600), 'vp-narrow')
  assert.equal(resolveViewportClass(768), 'vp-medium')
  assert.equal(resolveViewportClass(932), 'vp-medium')
  // 安卓平板横屏（KJR-W09 = 1000）、iPad 横屏（mini 1024 / Air 1180 / Pro 1194+）与 PC 宽窗口命中桌面布局。
  assert.equal(resolveViewportClass(959), 'vp-medium')
  assert.equal(resolveViewportClass(960), 'vp-medium vp-wide')
  assert.equal(resolveViewportClass(1000), 'vp-medium vp-wide')
  assert.equal(resolveViewportClass(1180), 'vp-medium vp-wide')
  assert.equal(resolveViewportClass(1440), 'vp-medium vp-wide')
  // 非法值按窄屏保守处理，避免误切桌面布局。
  assert.equal(resolveViewportClass(Number.NaN), 'vp-narrow')
  assert.equal(resolveViewportClass(-1), 'vp-narrow')
})

test('useViewportClass 用 getWindowInfo + onWindowResize 驱动页面级 class', () => {
  const hook = read('src/hooks/useViewportClass.ts')
  assert.ok(hook.includes('Taro.getWindowInfo'), '未读取真实 windowWidth')
  assert.ok(hook.includes('Taro.getSystemInfoSync'), '缺少低版本回退')
  assert.ok(hook.includes('Taro.onWindowResize'), '未监听窗口尺寸变化（旋转/拖拽）')
  assert.ok(hook.includes('Taro.offWindowResize'), '未在卸载时解绑监听')
  assert.ok(hook.includes('resolveViewportClass'), '未复用纯逻辑')
  assert.ok(hook.includes('@/utils/viewport'), '未导入无依赖的 viewport 纯逻辑')
})

test('真机诊断输出设备/窗口/屏幕信息并推断分屏压缩，且只打印宽度变化', () => {
  assert.equal(SPLIT_RATIO_THRESHOLD, 0.85)
  const base = {
    model: 'iPad14,3',
    platform: 'ios',
    windowHeight: 1024,
    screenHeight: 1194
  }
  // iPad 分屏主从：小程序只占右侧一栏（windowWidth 远小于 screenWidth）→ isSplit=true
  const split = buildViewportDiagnostics({ ...base, windowWidth: 600, screenWidth: 1194 })
  assert.equal(split.widthRatio, 0.5)
  assert.equal(split.isSplit, true)
  assert.equal(split.viewportClass, 'vp-narrow')
  assert.equal(split.model, 'iPad14,3')
  assert.equal(split.platform, 'ios')

  // iPad 全屏横屏：windowWidth 接近 screenWidth → isSplit=false，命中宽屏双栏
  const full = buildViewportDiagnostics({ ...base, windowWidth: 1194, screenWidth: 1194 })
  assert.equal(full.widthRatio, 1)
  assert.equal(full.isSplit, false)
  assert.equal(full.viewportClass, 'vp-medium vp-wide')

  // screenWidth 未知时宽度占比取 0，不误判分屏
  const unknown = buildViewportDiagnostics({ ...base, windowWidth: 1024, screenWidth: 0 })
  assert.equal(unknown.widthRatio, 0)
  assert.equal(unknown.isSplit, false)

  const hook = read('src/hooks/useViewportClass.ts')
  assert.ok(hook.includes('Taro.getDeviceInfo'), '诊断未读取设备型号/平台')
  assert.ok(hook.includes('buildViewportDiagnostics'), '诊断未复用纯逻辑')
  assert.ok(hook.includes("console.info('[viewport]'"), '缺少可检索的 [viewport] 诊断输出')
  assert.ok(hook.includes('lastDiagnosedWidth'), '未做宽度变化去重，拖拽窗口会刷屏')
  assert.ok(hook.includes('eslint-disable-next-line no-console'), 'console 输出未受控声明')
})

test('页面级根节点 AppShell / AdminGate 均挂载 viewport class', () => {
  const shell = read('src/components/layout/AppShell.tsx')
  const gate = read('src/components/AdminGate.tsx')
  assert.ok(shell.includes('useViewportClass()'), 'AppShell 未调用 useViewportClass')
  assert.ok(shell.includes('${viewportClassName}'), 'AppShell 根节点未拼接 viewport class')
  assert.ok(gate.includes('useViewportClass()'), 'AdminGate 未调用 useViewportClass')
  assert.equal(
    (gate.match(/admin-root \$\{themeClassName\} \$\{glassClassName\} \$\{viewportClassName\}/g) || [])
      .length,
    3,
    '管理台三个分支都应拼接 viewport class（loading / 非管理员 / 管理员）'
  )
})

test('responsive.scss 双轨断点：class 优先驱动 + @media 兜底，数值与纯逻辑一致', () => {
  const shared = read('src/styles/responsive.scss')
  for (const [mixin, cls, width] of [
    ['bp-medium', 'vp-medium', MEDIUM_MIN_WIDTH],
    ['bp-wide', 'vp-wide', WIDE_MIN_WIDTH]
  ]) {
    const block = shared.match(new RegExp(`@mixin ${mixin} \\{([\\s\\S]*?)\\n\\}`))
    assert.ok(block, `缺少 @mixin ${mixin}`)
    const body = block[1]
    assert.ok(body.includes(`:global(.${cls})`), `${mixin} 缺少 ${cls} class 驱动`)
    assert.ok(
      body.includes(`@media (min-width: ${width}px)`),
      `${mixin} 缺少 ${width}px @media 兜底，或与 viewport.ts 阈值不一致`
    )
    assert.ok(
      body.indexOf(`:global(.${cls})`) < body.indexOf('@media'),
      `${mixin} 应先输出 class 驱动分支再输出 @media 兜底`
    )
  }
})

test('关键页面与组件均接入 bp-wide / bp-medium 双轨 mixin，不再裸写断点', () => {
  const widePages = [
    'src/components/layout/AppShell.module.scss',
    'src/pages/home/index.module.scss',
    'src/pages/categories/index.module.scss',
    'src/pages/category/index.module.scss',
    'src/pages/entry/index.module.scss',
    'src/pages/favorites/index.module.scss',
    'src/pages/login/index.module.scss',
    'src/pages/mine/index.module.scss',
    'src/components/knowledge/AnswerContent.module.scss'
  ]
  for (const file of widePages) {
    const source = read(file)
    assert.ok(source.includes('@use'), `${file} 缺少 @use 导入`)
    assert.ok(source.includes('@include bp.bp-wide'), `${file} 未接入 bp-wide 双轨 mixin`)
    // AppShell 的 .shell 根节点自身需单独写 `&:global(.vp-wide)` + @media 兜底，允许保留兜底 @media；
    // 其余页面/组件不得裸写 960px @media（真机不生效）。
    if (file !== 'src/components/layout/AppShell.module.scss') {
      assert.ok(!/@media[^{]*min-width:\s*960px/.test(source), `${file} 裸写了 960px @media，真机不生效`)
    }
  }

  const mediumPages = [
    'src/pages/home/index.module.scss',
    'src/components/knowledge/ReadingCalendar.module.scss',
    'src/components/knowledge/DirectionCard.module.scss',
    'src/pages/admin/admin.module.scss'
  ]
  for (const file of mediumPages) {
    assert.ok(read(file).includes('@include bp.bp-medium'), `${file} 未接入 bp-medium 双轨 mixin`)
  }
  // AppShell 根节点自身的 padding-bottom 归零需同时命中 vp-wide 与 @media。
  const shell = read('src/components/layout/AppShell.module.scss')
  assert.ok(shell.includes('&:global(.vp-wide)'), 'AppShell .shell 缺少 vp-wide 自身命中')
})
