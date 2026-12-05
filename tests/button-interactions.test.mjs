// 交互一致性契约测试：所有按钮样式必须来自共享 mixin，禁止各页各写一套。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

const INTERACTIVE_STYLES = [
  'src/pages/home/index.module.scss',
  'src/pages/categories/index.module.scss',
  'src/pages/favorites/index.module.scss',
  'src/pages/category/index.module.scss',
  'src/pages/entry/index.module.scss',
  'src/pages/mine/index.module.scss',
  'src/pages/login/index.module.scss',
  'src/pages/admin/admin.module.scss',
  'src/components/knowledge/ResumeReadingDialog.module.scss',
  'src/components/knowledge/AnswerContent.module.scss',
  'src/components/ui/ui.module.scss'
]

test('按钮层级与按压反馈由 interactions.scss 单一来源定义', () => {
  const shared = read('src/styles/interactions.scss')
  for (const mixin of [
    '@mixin pressable',
    '@mixin btn-base',
    '@mixin btn-primary',
    '@mixin btn-secondary',
    '@mixin btn-soft',
    '@mixin btn-danger',
    '@mixin btn-link',
    '@mixin card-label',
    '@mixin surface-card'
  ]) {
    assert.ok(shared.includes(mixin), `共享样式缺少 ${mixin}`)
  }
  assert.ok(shared.includes('&:active'), '共享按压反馈缺失')
  assert.ok(
    !/#[0-9a-f]{6}/i.test(
      shared.replace(/#4f46e5|#e5e7eb|#f9fafb|#6b7280|#ef4444|#eef2ff|#1f2937|#9ca3af|#ffffff|#fee2e2/g, '')
    ),
    '共享样式不应写死主题色'
  )
})

test('各页面复用共享 mixin，不再内联独立按钮样式', () => {
  for (const file of INTERACTIVE_STYLES) {
    const style = read(file)
    assert.ok(style.includes("@use '../../styles/interactions.scss' as ui"), `${file} 未引入共享交互样式`)
    assert.match(style, /@include ui\./, `${file} 未复用任何共享 mixin`)
  }
})

test('首页卡片与主次按钮使用统一样式', () => {
  const style = read('src/pages/home/index.module.scss')
  for (const selector of ['.dailyCard', '.continue']) {
    const block = style.match(new RegExp(`${selector}\\s*\\{([\\s\\S]*?)\\}`))
    assert.ok(block, `首页缺少 ${selector} 样式`)
    assert.ok(block[1].includes('@include ui.surface-card'), `${selector} 未使用统一白卡`)
  }
  const primary = style.match(/\.dailyPrimary\s*\{([\s\S]*?)\}/)
  const secondary = style.match(/\.textAction\s*\{([\s\S]*?)\}/)
  assert.ok(primary && primary[1].includes('@include ui.btn-primary'), '开始阅读未使用主按钮')
  assert.ok(secondary && secondary[1].includes('@include ui.btn-secondary'), '重来/清除未使用次级按钮')
  assert.ok(style.includes('.sectionMore {\n  @include ui.btn-link;'), '区块链接未使用统一链接样式')
  for (const selector of ['.dailyLabel', '.sectionLabel']) {
    const block = style.match(new RegExp(`${selector}\\s*\\{([\\s\\S]*?)\\}`))
    assert.ok(block && block[1].includes('@include ui.card-label'), `${selector} 未使用统一卡片标签`)
  }
})

test('恢复弹窗三个按钮等宽', () => {
  const dialog = read('src/components/knowledge/ResumeReadingDialog.module.scss')
  for (const selector of ['.primary', '.secondary', '.dismiss']) {
    const block = dialog.match(new RegExp(`${selector}\\s*\\{([\\s\\S]*?)\\}`))
    assert.ok(block && block[1].includes('width: 100%'), `${selector} 未与弹窗按钮等宽`)
  }
})
