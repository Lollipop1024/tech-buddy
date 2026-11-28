// 主题模式契约测试：日间/夜间/跟随系统三态、系统跟随行为与默认选项。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('主题模式定义三态选项与默认日间', () => {
  const themes = read('src/theme/themes.ts')
  assert.ok(themes.includes("export type ThemeModeSetting = ThemeMode | 'system'"), '缺少 system 模式类型')
  const modeOptions = themes.match(/export const MODE_OPTIONS[\s\S]*?\n\]/)
  assert.ok(modeOptions, '缺少 MODE_OPTIONS')
  for (const label of ['日间', '夜间', '跟随系统']) {
    assert.ok(modeOptions[0].includes(label), `MODE_OPTIONS 缺少 ${label}`)
  }
  assert.ok(themes.includes("resolveMode(setting: ThemeModeSetting, systemMode: ThemeMode)"), '缺少模式解析函数')
})

test('store 持久化用户设置并以系统模式解析实际模式', () => {
  const store = read('src/store/useThemeStore.ts')
  assert.ok(store.includes("const initialMode: ThemeModeSetting = init.mode ?? 'light'"), '默认选项不是日间')
  assert.ok(store.includes('resolveMode(initialMode, initialSystem)'), '未用系统模式解析初始实际模式')
  assert.ok(store.includes('resolvedMode'), 'store 未暴露解析后的实际模式')
  assert.ok(store.includes("init.mode ?? 'light'"), '用户设置未持久化')
  assert.ok(/set\(\{ mode, resolvedMode: resolveMode\(mode, get\(\)\.systemMode\) \}\)/.test(store), '切换模式时未重新解析实际模式')
})

test('跟随系统时监听系统主题并实时切换', () => {
  const store = read('src/store/useThemeStore.ts')
  assert.ok(store.includes('Taro.onThemeChange'), '未订阅系统主题变化')
  assert.ok(/get\(\)\.mode === 'system'/.test(store), '仅 system 设置时改变实际模式')
  assert.ok(/set\(\{ systemMode: next, resolvedMode: next \}\)/.test(store), '系统变化未同步解析模式')
})

test('页面与图标消费方使用解析后的实际模式', () => {
  const hook = read('src/hooks/useThemeClass.ts')
  const root = read('src/components/ThemeRoot.tsx')
  const icon = read('src/components/design/ThemeIcon.tsx')
  assert.ok(hook.includes('state.resolvedMode'), '主题 class 未使用实际模式')
  assert.ok(root.includes('s.resolvedMode'), '主题根容器未使用实际模式')
  assert.ok(icon.includes('store.resolvedMode'), '图标着色未使用实际模式')
})

test('我的页将风格与模式合并为统一外观配置并带组合预览', () => {
  const mine = read('src/pages/mine/index.tsx')
  assert.ok(mine.includes('外观'), '我的页未合并为统一外观配置')
  assert.ok(mine.includes('appearanceCard'), '外观面板容器缺失')
  assert.ok(mine.includes('视觉风格') && mine.includes('明暗模式'), '外观缺少风格与模式两个维度')
  assert.ok(mine.includes('MODE_OPTIONS'), '我的页未接入三态模式选项')
  assert.ok(mine.includes('resolvedMode'), '跟随系统未标注当前实际模式')
  assert.ok(mine.includes('跟随系统时随手机设置自动切换'), '缺少跟随系统说明')
  assert.ok(mine.includes('当前组合预览'), '缺少风格 × 模式组合预览')
  assert.ok(mine.includes('appearanceVars'), '预览未取当前风格与实际模式的变量组合')
})
