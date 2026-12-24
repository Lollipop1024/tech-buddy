// 横屏导航体验契约：胶囊避让、来源 tab 高亮与返回按钮。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import {
  CAPSULE_GAP,
  CAPSULE_MAX_INSET,
  DESKTOP_INNER_BASE_PADDING,
  DESKTOP_INNER_MAX_WIDTH,
  resolveCapsuleRightPadding
} from '../src/utils/viewport.ts'
import { resolveOriginTab } from '../src/utils/origin-tab.ts'

const root = process.cwd()
const read = (rel) => readFileSync(join(root, rel), 'utf8')

test('桌面导航胶囊避让：窄窗口按胶囊左缘留白，宽窗口保持默认内边距', () => {
  assert.equal(DESKTOP_INNER_MAX_WIDTH, 1180)
  assert.equal(DESKTOP_INNER_BASE_PADDING, 24)
  assert.equal(CAPSULE_GAP, 8)
  assert.equal(CAPSULE_MAX_INSET, 160)

  // 安卓平板横屏 1000px：内容区右缘 = 1000，胶囊左缘约 900 → 需预留 1000-900+8 = 108px。
  assert.equal(resolveCapsuleRightPadding(1000, 900), 108)
  // 胶囊越靠左，留白越大，但不超过上限，避免挤没内容区。
  assert.equal(resolveCapsuleRightPadding(1000, 700), CAPSULE_MAX_INSET)
  // 宽屏 PC 1440px：内容区居中右缘 = (1440+1180)/2 = 1310，胶囊左缘 1340 → 无需额外留白。
  assert.equal(resolveCapsuleRightPadding(1440, 1340), DESKTOP_INNER_BASE_PADDING)
  // 胶囊坐标不可测（0/负数/NaN）时回退默认内边距，不影响布局。
  assert.equal(resolveCapsuleRightPadding(1000, 0), DESKTOP_INNER_BASE_PADDING)
  assert.equal(resolveCapsuleRightPadding(1000, -1), DESKTOP_INNER_BASE_PADDING)
  assert.equal(resolveCapsuleRightPadding(1000, Number.NaN), DESKTOP_INNER_BASE_PADDING)
  assert.equal(resolveCapsuleRightPadding(0, 900), DESKTOP_INNER_BASE_PADDING)
})

test('useCapsuleRightInset 读取胶囊矩形并随窗口变化更新', () => {
  const hook = read('src/hooks/useCapsuleRightInset.ts')
  assert.ok(hook.includes('Taro.getMenuButtonBoundingClientRect'), '未读取胶囊矩形')
  assert.ok(hook.includes('Taro.getWindowInfo'), '未读取窗口宽度')
  assert.ok(hook.includes('Taro.onWindowResize'), '未监听旋转/缩放')
  assert.ok(hook.includes('Taro.offWindowResize'), '未在卸载时解绑监听')
  assert.ok(hook.includes('resolveCapsuleRightPadding'), '未复用纯逻辑')
  assert.ok(hook.includes("process.env.TARO_ENV !== 'h5'"), 'H5 无胶囊 API 应跳过')

  const shell = read('src/components/layout/AppShell.tsx')
  assert.ok(shell.includes('useCapsuleRightInset()'), 'AppShell 未接入胶囊避让')
  assert.ok(shell.includes('paddingRight: `${capsulePaddingRight}px`'), '.desktopInner 未应用动态右内边距')
})

test('resolveOriginTab 从页面栈推断最近 tab 归属，无命中返回 null', () => {
  const tabRoutes = {
    home: '/pages/home/index',
    categories: '/pages/categories/index',
    favorites: '/pages/favorites/index',
    mine: '/pages/mine/index'
  }
  // 首页直达详情
  assert.equal(
    resolveOriginTab([{ route: 'pages/home/index' }, { route: 'pages/entry/index' }], tabRoutes),
    'home'
  )
  // 专题 → 章节页 → 详情：跳过非 tab 的 category 页，归属 categories
  assert.equal(
    resolveOriginTab(
      [
        { route: 'pages/categories/index' },
        { route: 'pages/category/index' },
        { route: 'pages/entry/index' }
      ],
      tabRoutes
    ),
    'categories'
  )
  // 收藏页直达
  assert.equal(
    resolveOriginTab([{ route: 'pages/favorites/index' }, { route: 'pages/entry/index' }], tabRoutes),
    'favorites'
  )
  // 冷启动/直达无来源 tab 页
  assert.equal(resolveOriginTab([{ route: 'pages/entry/index' }], tabRoutes), null)
  assert.equal(resolveOriginTab([], tabRoutes), null)
})

test('返回按钮：AppShell 支持 showBack，goBack 栈深>1 时 navigateBack 否则回首页', () => {
  const shell = read('src/components/layout/AppShell.tsx')
  assert.ok(shell.includes('showBack?: boolean'), 'AppShell 缺少 showBack 属性')
  assert.ok(shell.includes('onClick={goBack}'), '返回按钮未绑定 goBack')
  assert.ok(shell.includes("name='arrowleft'"), '返回按钮未使用 arrowleft 主题图标')
  assert.ok((shell.match(/name='arrowleft'/g) || []).length === 2, '桌面与移动返回按钮都应使用图标')
  const styles = read('src/components/layout/AppShell.module.scss')
  assert.ok(styles.includes('.backButton'), '缺少桌面返回按钮样式')
  assert.ok(styles.includes('.mobileBackButton'), '缺少移动端返回按钮样式')
  const router = read('src/router/index.ts')
  assert.ok(router.includes('getPageStackDepth() > 1'), 'goBack 未判断栈深')
  assert.ok(router.includes('Taro.navigateBack()'), 'goBack 未调用 navigateBack')
  assert.ok(router.includes('goHome()'), 'goBack 缺少回首页兜底')
})
