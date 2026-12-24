// 底栏「图标上跳」动效契约：复用全局动画基建、挂载后触发、尊重减弱动态效果。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('上跳关键帧与动画类复用全局令牌，并纳入减弱动态效果降级', () => {
  const app = read('src/app.scss')
  const keyframes = app.match(/@keyframes tb-tab-icon-jump\s*\{([\s\S]*?)\n\}/)
  assert.ok(keyframes, '缺少 tb-tab-icon-jump 关键帧')
  assert.match(keyframes[1], /translateY\(-10px\)/, '缺少上移峰值')
  assert.match(keyframes[1], /scale\(1\.28\)/, '缺少放大峰值')
  assert.match(keyframes[1], /translateY\(2px\) scale\(0\.92\)/, '缺少回落过冲')
  assert.match(keyframes[1], /translateY\(0\) scale\(1\)/, '起止未回到静止态')

  const motion = app.match(/\.tb-motion-tab-jump\s*\{([\s\S]*?)\}/)
  assert.ok(motion, '缺少 tb-motion-tab-jump 动画类')
  assert.match(motion[1], /var\(--duration-lg/, '未复用统一时长令牌')
  assert.match(motion[1], /var\(--ease-out/, '未复用统一缓动令牌')
  assert.match(motion[1], /both/, '动画未填充起止态')

  const reduced = app.match(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/)
  assert.ok(reduced && reduced[1].includes('.tb-motion-tab-jump'), '上跳动画未纳入减弱动态效果降级')
})

test('TabBar 用模块级待播标记在挂载后触发上跳，仅作用于本次切换的选中项', () => {
  const tab = read('src/components/design/TabBar.tsx')
  assert.match(tab, /let pendingTabJump: TabKey \| null = null/, '缺少模块级待播标记')
  assert.match(tab, /function markPendingTabJump/, '缺少标记写入函数')
  assert.match(tab, /function consumePendingTabJump/, '缺少标记消费函数')
  assert.match(tab, /useState<TabKey \| null>\(consumePendingTabJump\)/, '未在挂载时惰性消费标记')
  assert.match(tab, /if \(!isActive\)\s*\{\s*markPendingTabJump\(key\)\s*goTab\(key\)/, '点击切换未先标记再跳转')
  assert.match(tab, /isActive && jumpKey === key \? `\$\{styles\.tabIcon\} tb-motion-tab-jump`/, '动画类未限定在本次切换的选中项')
})

test('switchTab 复用页面实例时底栏通过切页事件驱动上跳，目录采用同步缓存消除骨架屏闪烁', () => {
  const router = read('src/router/index.ts')
  const tab = read('src/components/design/TabBar.tsx')
  const hooks = read('src/hooks/useKnowledge.ts')

  assert.match(router, /export function onTabSwitch/, '路由层缺少 tab 切换订阅')
  assert.match(router, /void Taro\.switchTab\(\{ url: TAB_ROUTES\[key\] \}\)/, 'goTab 应使用 switchTab 复用 tab 页面实例')
  const goTabBody = router.match(/export function goTab\(key: TabKey\): void \{([\s\S]*?)\n\}/)?.[1] ?? ''
  assert.ok(!goTabBody.includes('reLaunch'), 'goTab 不得回退到 reLaunch')
  assert.match(tab, /onTabSwitch\(\(key\) =>/, '底栏未订阅切页事件，复用页面时不会播放上跳')
  assert.match(tab, /setJumpKey\(null\)[\s\S]*?nextTick\(\(\) => setJumpKey\(key\)\)/, '切页事件未先清空再置位，动画无法重播')
  assert.match(hooks, /let cachedCatalogResult: CatalogResult \| null = null/, '缺少目录结果同步缓存')
  assert.match(hooks, /useState<CatalogResult \| null>\(cachedCatalogResult\)/, 'useCatalog 首帧未同步读取缓存')
  assert.match(hooks, /const \[isLoading, setIsLoading\] = useState\(cachedCatalogResult === null\)/, '缓存命中时仍会闪骨架屏')
})
