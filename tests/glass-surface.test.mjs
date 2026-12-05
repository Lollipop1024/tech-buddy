// 毛玻璃契约守卫：限制使用范围、强制实底降级、阻止正文表面被玻璃化。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const root = process.cwd()
const read = (rel) => readFileSync(join(root, rel), 'utf8')

const THEMES = ['cartoon', 'minimal', 'cool', 'ocean', 'sand', 'fresh']
const MODES = ['light', 'dark']

/**
 * 读取主题块内的 rgba 令牌，统一成无空格字符串便于跨文件比较。
 * @param {string} source - 文件内容
 * @param {RegExp} pattern - 匹配 rgba(...) 的正则，第一组为完整 rgba 表达式
 * @returns {string | undefined} 归一化后的 rgba 值
 */
function readTint(source, pattern) {
  const matched = source.match(pattern)
  return matched?.[1].replace(/\s+/g, '')
}

test('12 套主题的 --glass-tint 在 themes.ts 与 app.scss 中一致，且透明度不低于 0.8', () => {
  const themesTs = read('src/theme/themes.ts')
  const appScss = read('src/app.scss')
  assert.ok(themesTs.includes("'--glass-tint': string"), '主题接口缺少 --glass-tint')

  for (const theme of THEMES) {
    for (const mode of MODES) {
      const blockName = `${theme}${mode === 'light' ? 'Light' : 'Dark'}`
      const tsBlock = themesTs.match(new RegExp(`const ${blockName}: ThemeVars = \\{([\\s\\S]*?)\\n\\}`))
      const scssBlock = appScss.match(new RegExp(`\\.theme-${theme}\\.${mode}\\s*\\{([\\s\\S]*?)\\n\\}`))
      assert.ok(tsBlock, `themes.ts 缺少 ${blockName}`)
      assert.ok(scssBlock, `app.scss 缺少 ${theme}/${mode}`)

      const tsTint = readTint(tsBlock[1], /'--glass-tint':\s*'([^']+)'/)
      const scssTint = readTint(scssBlock[1], /--glass-tint:\s*([^;]+);/)
      assert.ok(tsTint && scssTint, `${theme}/${mode} 缺少毛玻璃着色`)
      assert.equal(scssTint, tsTint, `${theme}/${mode} 的 --glass-tint 不一致`)

      const alpha = Number(scssTint.match(/,([\d.]+)\)$/)?.[1])
      assert.ok(alpha >= 0.8, `${theme}/${mode} 的毛玻璃着色过透（${alpha}），文字对比度不可控`)
    }
  }
  assert.equal((appScss.match(/--glass-tint:/g) || []).length, 12, '毛玻璃着色必须恰好覆盖 12 套主题')
  assert.ok(appScss.includes('--glass-blur: 16px'), '缺少全局模糊半径令牌')
  assert.ok(appScss.includes('--glass-overlay: rgba(17, 24, 39, 0.48)'), '缺少遮罩底色令牌')
})

test('毛玻璃 mixin 先声明回退样式，再由 glass-on class 与 @supports 双层守卫', () => {
  const shared = read('src/styles/interactions.scss')
  const supportsGuard = '@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))'

  for (const [name, fallback] of [
    ['glass-surface', 'background: var(--surface, #fff)'],
    ['glass-overlay', 'background: var(--glass-overlay, rgba(17, 24, 39, 0.48))']
  ]) {
    const block = shared.match(new RegExp(`@mixin ${name} \\{([\\s\\S]*?)\\n\\}`))
    assert.ok(block, `缺少 @mixin ${name}`)
    const body = block[1]
    assert.ok(body.includes(fallback), `${name} 缺少回退样式`)
    assert.ok(body.includes(':global(.glass-on) &'), `${name} 缺少 glass-on 开关守卫`)
    assert.ok(body.includes(supportsGuard), `${name} 缺少 @supports 守卫`)
    assert.ok(body.indexOf(fallback) < body.indexOf(':global(.glass-on)'), `${name} 的回退样式必须写在开关守卫之前`)
    assert.ok(body.indexOf(':global(.glass-on)') < body.indexOf('@supports'), `${name} 应先判断开关再判断平台能力`)
    assert.ok(body.includes('-webkit-backdrop-filter: blur(var(--glass-blur'), `${name} 缺少 webkit 前缀`)
    assert.ok(body.includes('backdrop-filter: blur(var(--glass-blur'), `${name} 缺少标准属性`)
  }
})

test('毛玻璃只应用于导航层与弹窗遮罩，弹窗面板保持实底', () => {
  const shell = read('src/components/layout/AppShell.module.scss')
  const tabBar = read('src/components/design/design.module.scss')
  assert.equal((shell.match(/@include ui\.glass-surface/g) || []).length, 2, '移动端与桌面端头部都应接入毛玻璃')
  assert.ok(tabBar.includes('@include ui.glass-surface'), '底部 TabBar 未接入毛玻璃')

  for (const file of [
    'src/components/knowledge/ResumeReadingDialog.module.scss',
    'src/components/knowledge/EntryFeedbackDialog.module.scss'
  ]) {
    const dialog = read(file)
    assert.ok(dialog.includes('@include ui.glass-overlay'), `${file} 遮罩未接入毛玻璃`)
    assert.ok(!dialog.includes('rgba(17, 24, 39, 0.48)'), `${file} 遮罩底色应走 --glass-overlay 令牌`)
    assert.match(dialog, /\.dialog\s*\{[^}]*background: var\(--surface/s, `${file} 弹窗面板必须保持实底`)
  }
})

test('正文卡片、长列表与首页 Hero 不得使用 backdrop-filter', () => {
  for (const file of [
    'src/components/ui/ui.module.scss',
    'src/components/knowledge/AnswerContent.module.scss',
    'src/components/knowledge/EntryListItem.module.scss',
    'src/pages/home/index.module.scss',
    'src/pages/entry/index.module.scss'
  ]) {
    assert.ok(!read(file).includes('backdrop-filter'), `${file} 不应出现毛玻璃`)
  }
})

test('毛玻璃开关默认开启，与主题共用持久化快照并可在冷启动恢复', () => {
  const store = read('src/store/useThemeStore.ts')
  assert.ok(store.includes("const KEY = 'app_theme_v1'"), '持久化 key 未与主题共用')
  assert.ok(store.includes('glassEnabled: boolean'), '持久化结构缺少 glassEnabled')
  assert.ok(store.includes('const initialGlassEnabled = init.glassEnabled !== false'), '默认值不是开启')
  assert.ok(store.includes('glassEnabled: initialGlassEnabled'), '初始状态未恢复持久化值')
  assert.ok(store.includes('setGlassEnabled: (glassEnabled) =>'), '未暴露 setGlassEnabled')
  assert.ok(/write\(\{ theme: get\(\)\.theme, mode: get\(\)\.mode, glassEnabled \}\)/.test(store), '切换开关未写入完整快照')
  assert.ok(store.includes('write({ theme: get().theme, mode, glassEnabled: get().glassEnabled })'), '切换模式丢失开关')
  assert.ok(store.includes('write({ theme, mode: get().mode, glassEnabled: get().glassEnabled })'), '切换风格丢失开关')
})

test('毛玻璃 class 与主题 class 一起下沉到页面级根节点', () => {
  const hook = read('src/hooks/useGlassClass.ts')
  assert.ok(hook.includes("return enabled ? 'glass-on' : 'glass-off'"), 'Hook 未输出开关 class')
  assert.ok(hook.includes('state.glassEnabled'), 'Hook 未读取 store')

  const shell = read('src/components/layout/AppShell.tsx')
  const gate = read('src/components/AdminGate.tsx')
  const root = read('src/components/ThemeRoot.tsx')
  assert.ok(shell.includes('useGlassClass()'), 'AppShell 未挂载毛玻璃 class')
  assert.ok(/\$\{styles\.shell\} \$\{themeClassName\} \$\{glassClassName\}/.test(shell), 'AppShell 根节点未拼接开关 class')
  assert.ok(gate.includes('useGlassClass()'), 'AdminGate 未挂载毛玻璃 class')
  assert.equal(
    (gate.match(/admin-root \$\{themeClassName\} \$\{glassClassName\}/g) || []).length,
    3,
    '管理台三个分支都应拼接开关 class'
  )
  assert.ok(root.includes('${glassClassName}'), 'ThemeRoot 未挂载开关 class')
})

test('我的页外观面板提供毛玻璃开关并说明范围与降级', () => {
  const mine = read('src/pages/mine/index.tsx')
  assert.ok(mine.includes('毛玻璃效果'), '外观面板缺少毛玻璃分组')
  assert.ok(mine.includes('checked={glassEnabled}'), '开关未绑定 store 状态')
  assert.ok(mine.includes('setGlassEnabled(event.detail.value)'), '开关未写入 store')
  assert.ok(mine.includes('导航栏与弹窗背景模糊'), '缺少作用范围说明')
  assert.ok(mine.includes('不支持的设备自动回退实底'), '缺少降级说明')
  const styles = read('src/pages/mine/index.module.scss')
  assert.ok(styles.includes('.glassRow') && styles.includes('.glassSwitch'), '开关样式缺失')
})

test('设计规范记录毛玻璃开关的默认值、范围与持久化', () => {
  const spec = read('docs/ui-design-spec.md')
  assert.ok(spec.includes('### 3.3.1.1 用户开关与跨页面一致性'), '设计规范缺少开关章节')
  assert.ok(spec.includes('默认开启') && spec.includes('app_theme_v1'), '默认值或持久化约定未记录')
  assert.ok(spec.includes('在所有页面统一保持实底'), '跨页面一致性范围未记录')
})
