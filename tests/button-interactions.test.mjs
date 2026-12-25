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
    '@mixin qa-action',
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
  const danger = style.match(/\.clearAction\s*\{([\s\S]*?)\}/)
  assert.ok(primary && primary[1].includes('@include ui.btn-primary'), '开始阅读未使用主按钮')
  assert.ok(danger && danger[1].includes('@include ui.btn-danger'), '清除未使用危险按钮')
  assert.ok(!style.includes('.textAction'), '首页仍残留已下线的次级按钮样式')
  assert.ok(style.includes('.sectionMore {\n  @include ui.btn-link;'), '区块链接未使用统一链接样式')
  for (const selector of ['.dailyLabel', '.sectionLabel']) {
    const block = style.match(new RegExp(`${selector}\\s*\\{([\\s\\S]*?)\\}`))
    assert.ok(block && block[1].includes('@include ui.card-label'), `${selector} 未使用统一卡片标签`)
  }
})

test('详情页反馈与收藏按钮共用同一胶囊样式', () => {
  const style = read('src/pages/entry/index.module.scss')
  const shared = style.match(/\.feedback,\s*\.favorite\s*\{([\s\S]*?)\}/)
  assert.ok(shared, '反馈与收藏未共用同一样式块')
  assert.ok(shared[1].includes('@include ui.qa-action'), '未按共享 qa-action mixin 统一几何与按压')
  // 共用块内不得再写几何覆盖，否则高度/圆角会再次分叉
  assert.ok(!/min-height|padding:|border-radius:|font-size:/.test(shared[1]), '共用块内仍有独立几何声明')
  const favoriteOn = style.match(/\.favoriteOn\s*\{([\s\S]*?)\}/)
  assert.ok(favoriteOn && favoriteOn[1].includes('background: var(--primary-soft'), '已收藏未用浅主色底')
  assert.ok(favoriteOn[1].includes('color: var(--primary'), '已收藏文字未取主色')
})

test('详情页反馈与收藏均带主题图标且结构一致', () => {
  const page = read('src/pages/entry/index.tsx')
  const feedback = page.match(/<View className=\{styles\.feedback\}[\s\S]*?<\/View>/)
  const favorite = page.match(/<View\s+className=\{`\$\{styles\.favorite\}[\s\S]*?<\/View>/)
  assert.ok(feedback, '反馈按钮缺失')
  assert.ok(favorite, '收藏按钮未改为 View（纯 Text 无法容纳图标）')
  assert.match(feedback[0], /<ThemeIcon name='circlehelp'/, '反馈缺少问号图标')
  assert.match(favorite[0], /<ThemeIcon name='bookmark'/, '收藏缺少书签图标')
  // 预生成 SVG 图标不继承 CSS：选中态必须用 active 主色变体，与浅主色底形成对比
  assert.match(favorite[0], /state=\{favorited \? 'active' : 'inactive'\}/, '收藏未按选中态切换图标着色')
})

test('恢复弹窗三个按钮等宽', () => {
  const dialog = read('src/components/knowledge/ResumeReadingDialog.module.scss')
  for (const selector of ['.primary', '.secondary', '.dismiss']) {
    const block = dialog.match(new RegExp(`${selector}\\s*\\{([\\s\\S]*?)\\}`))
    assert.ok(block && block[1].includes('width: 100%'), `${selector} 未与弹窗按钮等宽`)
  }
})
