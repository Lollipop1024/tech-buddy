// 页面结构测试：知识库路由、响应式外壳与旧出题页面清理。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const exists = (rel) => fs.existsSync(path.join(root, rel))

const MAIN_PAGES = ['home', 'categories', 'category', 'entry', 'favorites', 'mine', 'help', 'login']
const ADMIN_PAGES = ['home', 'feedback']

test('app.config 只注册知识库页面与 admin 分包', () => {
  const config = read('src/app.config.ts')
  for (const page of MAIN_PAGES) assert.ok(config.includes(`'pages/${page}/index'`), `缺少页面 ${page}`)
  for (const page of ADMIN_PAGES) assert.ok(config.includes(`'${page}/index'`), `缺少管理页 ${page}`)
  for (const dead of ['practice', 'question-bank', 'interview', 'history']) {
    assert.ok(!config.includes(dead), `旧路由 ${dead} 未移除`)
  }
  // 自定义 tabBar（custom: true）仅用于启用 wx.switchTab 复用 tab 页面实例、消除切 tab 闪屏；
  // 不得启用微信原生绘制，底栏仍由 AppShell 自绘。
  assert.match(config, /tabBar:\s*\{[\s\S]*?custom:\s*true/, '应注册自定义 tabBar 以启用 switchTab')
  for (const tab of ['home', 'categories', 'favorites', 'mine']) {
    assert.ok(config.includes(`pagePath: 'pages/${tab}/index'`), `tabBar.list 缺少 ${tab}`)
  }
  assert.ok(exists('src/custom-tab-bar/index.tsx'), '缺少自定义 tabBar 空壳组件')
  assert.ok(exists('src/custom-tab-bar/index.module.scss'), '缺少自定义 tabBar 空壳样式')
})

test('所有主包页面具备 tsx / config / scss 三件套并启用自定义导航', () => {
  for (const page of MAIN_PAGES) {
    const dir = `src/pages/${page}`
    assert.ok(exists(`${dir}/index.tsx`), `${page} 缺少 index.tsx`)
    assert.ok(exists(`${dir}/index.module.scss`), `${page} 缺少样式`)
    assert.match(read(`${dir}/index.config.ts`), /navigationStyle: 'custom'/)
    assert.ok(read(`${dir}/index.tsx`).includes('AppShell'), `${page} 未使用响应式外壳`)
  }
})

test('响应式外壳包含移动端与桌面端断点', () => {
  const shell = read('src/components/layout/AppShell.tsx')
  const styles = read('src/components/layout/AppShell.module.scss')
  const global = read('src/app.scss')
  assert.ok(shell.includes('TabBar'), '移动端底栏缺失')
  assert.ok(shell.includes('desktopHeader'), '桌面导航缺失')
  // 断点走 responsive.scss 双轨 mixin（class 驱动真机 + @media 兜底），不再裸写 @media。
  assert.match(styles, /@include\s+bp\.bp-medium/)
  assert.match(styles, /@include\s+bp\.bp-wide/)
  assert.match(styles, /max-width:\s*1180px/)
  assert.ok(!global.includes('53.3px'), '不得再把桌面端强制压成 400px 手机框')
})

test('主题 class 挂在页面级组件（小程序端 App 层状态更新不传播）', () => {
  const hook = read('src/hooks/useThemeClass.ts')
  const shell = read('src/components/layout/AppShell.tsx')
  const gate = read('src/components/AdminGate.tsx')
  assert.ok(hook.includes('themeClass'), '缺少页面级主题 class Hook')
  assert.ok(shell.includes('useThemeClass()'), 'AppShell 根节点未挂载主题 class')
  assert.ok(
    /className=\{`\$\{styles\.shell\} \$\{themeClassName\} \$\{glassClassName\} \$\{viewportClassName\}`\}/.test(shell),
    'AppShell 根 View 未拼接主题 class、毛玻璃开关与视口响应式 class'
  )
  assert.ok(shell.includes('useGlassClass()'), 'AppShell 根节点未挂载毛玻璃开关 class')
  assert.ok(shell.includes('useViewportClass()'), 'AppShell 根节点未挂载视口响应式 class')
  assert.ok(gate.includes('useThemeClass()'), 'AdminGate 根节点未挂载主题 class')
})

test('路由层只暴露知识库语义导航', () => {
  const router = read('src/router/index.ts')
  for (const fn of ['goCategories', 'goCategory', 'goEntry', 'goFavorites', 'goHelp', 'goLogin', 'goAdminHome']) {
    assert.ok(router.includes(fn), `缺少导航函数 ${fn}`)
  }
  assert.ok(!router.includes('goPractice'), '旧的刷题导航未清理')
  assert.ok(!router.includes('goQuestionBank'), '旧题库导航未清理')
  for (const fn of ['goAdminCategories', 'goAdminEntries', 'goAdminSettings']) {
    assert.ok(!router.includes(fn), `已删页面导航 ${fn} 未清理`)
  }
})

test('出题功能相关目录与文件已删除', () => {
  for (const target of [
    'apps',
    'shared',
    'scripts/parse-md.mjs',
    'scripts/quiz-gen.SKILL.md',
    'scripts/sync-shared.mjs',
    'src/pages/practice',
    'src/pages/question-bank',
    'src/services/logic',
    'src/services/repository',
    'src/components/interview',
    'src/mock/bundle-sample.ts',
    'tests/quiz-gen.test.mjs'
  ]) {
    assert.ok(!exists(target), `出题残留：${target}`)
  }
})
