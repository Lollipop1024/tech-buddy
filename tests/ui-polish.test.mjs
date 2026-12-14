// 界面全面优化契约测试：主题 token、统一字阶、加载反馈与区块图标。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('主题注册表与全局样式补齐语义浅底与 Hero 渐变', () => {
  const themes = read('src/theme/themes.ts')
  const app = read('src/app.scss')
  for (const token of ['--success-soft', '--warning-soft', '--danger-soft', '--hero-gradient']) {
    // themes.ts：接口 + 6 套变体；app.scss：6 个主题块
    assert.ok((themes.match(new RegExp(token, 'g')) || []).length >= 7, `themes.ts 缺少 ${token}`)
    assert.ok((app.match(new RegExp(token, 'g')) || []).length >= 6, `app.scss 缺少 ${token}`)
  }
})

test('管理台根节点继承主题文字色，暗色主题标题不继承 page 硬编码深色', () => {
  const app = read('src/app.scss')
  const rootBlock = app.match(/\.admin-root\s*\{([^}]*)\}/)
  assert.ok(rootBlock && rootBlock[1].includes('color: var(--text)'), 'admin-root 未设置主题文字色')
  const gate = read('src/components/AdminGate.tsx')
  assert.ok(gate.includes('admin-root'), 'AdminGate 根节点未挂 admin-root')
  const admin = read('src/pages/admin/admin.module.scss')
  assert.ok(/\.title\s*\{[^}]*color: var\(--text/s.test(admin), '管理页主标题未显式使用主题文字色')
  assert.ok(/\.sectionTitle\s*\{[^}]*color: var\(--text/s.test(admin), '管理页区块标题未显式使用主题文字色')
})

test('反馈管理列表与筛选区留白，处理记录输入框锁定 border-box 防溢出', () => {
  const admin = read('src/pages/admin/admin.module.scss')
  assert.match(admin, /\.feedbackList\s*\{[^}]*margin-top/s, '反馈列表与筛选区缺少间距')
  assert.ok(!/\.input,/.test(admin), '整包导入输入框样式未清理')
  assert.match(admin, /\.noteInput\s*\{[^}]*box-sizing: border-box/s, '处理记录输入框未锁 border-box')
  const help = read('src/pages/help/index.module.scss')
  assert.match(help, /\.textarea\s*\{[^}]*box-sizing: border-box/s, '问题描述文本框未锁 border-box')
  assert.match(help, /\.input\s*\{[^}]*box-sizing: border-box/s, '联系方式输入框未锁 border-box')
})

test('我的页统计卡片数字与标签双向居中且保留窄屏换行', () => {
  const mine = read('src/pages/mine/index.module.scss')
  const stats = mine.match(/\.stats\s*\{([^}]*)\}/)
  const stat = mine.match(/\.stat\s*\{([^}]*)\}/)
  assert.ok(stats && /flex-wrap:\s*wrap/.test(stats[1]), '统计行未保留窄屏换行')
  assert.ok(stat, '统计卡片样式缺失')
  // 目标元素限 .stat 内数值/标签：双向居中，不触碰外层间距与换行
  for (const decl of ['display: flex', 'flex-direction: column', 'align-items: center', 'justify-content: center', 'text-align: center']) {
    assert.ok(stat[1].includes(decl), `统计卡片缺少 ${decl}`)
  }
  const value = mine.match(/\.statValue\s*\{([^}]*)\}/)
  const label = mine.match(/\.statLabel\s*\{([^}]*)\}/)
  assert.ok(value && /font-size:\s*20px/.test(value[1]), '数字字阶被改动')
  assert.ok(label && /margin-top:\s*4px/.test(label[1]), '标签间距被改动')
})

test('首页阅读概览三列数字与标签居中且等宽', () => {
  const home = read('src/pages/home/index.module.scss')
  const row = home.match(/\.todayStats\s*\{([^}]*)\}/)
  const item = home.match(/\.todayStat\s*\{([^}]*)\}/)
  assert.ok(row && /justify-content:\s*center/.test(row[1]), '阅读概览整组未居中')
  assert.ok(row && /flex-wrap:\s*nowrap/.test(row[1]), '三列等宽结构被改动')
  assert.ok(item, '阅读概览单列样式缺失')
  for (const decl of ['flex: 1', 'flex-direction: column', 'align-items: center', 'text-align: center']) {
    assert.ok(item[1].includes(decl), `阅读概览单列缺少 ${decl}`)
  }
  const label = home.match(/\.todayLabel\s*\{([^}]*)\}/)
  assert.ok(label && /margin-top:\s*4px/.test(label[1]), '标签间距被改动')
})

test('管理台首页只保留批量导入与反馈两个入口', () => {
  const home = read('src/pages/admin/home/index.tsx')
  assert.ok(home.includes('批量导入数据包'), '主发布路径入口缺失')
  assert.ok(home.includes('反馈管理'), '反馈入口缺失')
  assert.ok(!home.includes('Textarea'), '整包导入文本框未移除')
  assert.ok(!home.includes('整包导入'), '整包导入未移除')
})

test('Hero 渐变与主题风格匹配，不写死单一配色', () => {
  const home = read('src/pages/home/index.module.scss')
  assert.ok(home.includes('var(--hero-gradient'), '首页 Hero 未使用主题渐变变量')
  const app = read('src/app.scss')
  // 三套风格各自有独立的渐变取值，而非共用一套
  const gradients = [...app.matchAll(/--hero-gradient: ([^;]+);/g)].map((match) => match[1])
  assert.ok(new Set(gradients).size >= 4, 'Hero 渐变取值未按风格区分')
})

test('设计层提供统一字阶 mixin，页面标题对齐主题风格', () => {
  const shared = read('src/styles/interactions.scss')
  for (const mixin of ['@mixin type-caption', '@mixin type-meta', '@mixin type-body', '@mixin type-text', '@mixin type-emphasis', '@mixin type-section', '@mixin type-page', '@mixin type-hero']) {
    assert.ok(shared.includes(mixin), `字阶缺少 ${mixin}`)
  }
  const home = read('src/pages/home/index.module.scss')
  assert.ok(home.includes('@include ui.type-hero'), '首页 Hero 标题未走统一字阶')
  assert.ok(home.includes('@include ui.type-section'), '首页区块标题未走统一字阶')
})

test('触控热区、字阶与间距令牌由 app.scss 定义并被共享样式消费', () => {
  const app = read('src/app.scss')
  const shared = read('src/styles/interactions.scss')
  const ui = read('src/components/ui/ui.module.scss')

  for (const token of ['--tap-min: 44px', '--fs-caption', '--fs-hero', '--space-4', '--space-6']) {
    assert.ok(app.includes(token), `app.scss 缺少令牌 ${token}`)
  }
  for (const token of ['--tap-min', '--fs-body', '--fs-section', '--space-4']) {
    assert.ok(shared.includes(`var(${token}`), `共享交互样式未消费令牌 ${token}`)
  }
  assert.ok(ui.includes('var(--space-4'), '通用卡片未使用间距令牌')
  assert.ok(ui.includes('var(--fs-caption'), '通用标签未使用字阶令牌')
})

test('目录加载反馈覆盖首页/专题/我的/收藏', () => {
  const home = read('src/pages/home/index.tsx')
  const categories = read('src/pages/categories/index.tsx')
  const mine = read('src/pages/mine/index.tsx')
  const favorites = read('src/pages/favorites/index.tsx')
  for (const [file, content, label] of [
    [home, home, '首页'],
    [categories, categories, '专题页'],
    [mine, mine, '我的页'],
    [favorites, favorites, '收藏页']
  ]) {
    assert.ok(content.includes('Skeleton'), `${label}缺少骨架屏`)
    assert.ok(content.includes('isLoading'), `${label}未接入加载状态`)
  }
  assert.ok(home.includes('目录加载失败'), '首页缺少加载失败提示')
  assert.ok(home.includes('refresh()'), '首页缺少重试入口')
})

test('区块头部统一图标，增强分区识别', () => {
  const home = read('src/pages/home/index.tsx')
  const mine = read('src/pages/mine/index.tsx')
  assert.ok(home.includes("name='grid'") && home.includes("name='history'") && home.includes("name='bookopen'"), '首页区块图标不全')
  assert.ok(mine.includes("name='history'") && mine.includes("name='bookopen'") && mine.includes("name='settings'") && mine.includes("name='grid'"), '我的页区块图标不全')
})

test('语义浅底替换硬编码，状态色全部走主题变量', () => {
  const ui = read('src/components/ui/ui.module.scss')
  assert.ok(ui.includes('var(--success-soft'), '通用成功标签未走主题 token')
  assert.ok(ui.includes('var(--warning-soft'), '通用警示标签未走主题 token')
  assert.ok(ui.includes('var(--danger-soft'), '通用危险标签未走主题 token')
  const shared = read('src/styles/interactions.scss')
  assert.ok(shared.includes('var(--danger-soft'), '危险按钮浅底未走主题 token')
})

test('问候语语气自然，Hero 保留全部信息并采用现代装饰', () => {
  const pool = read('src/mock/daily-greetings.ts')
  const entries = [...pool.matchAll(/^  '(.+)',?$/gm)].map((match) => match[1])
  assert.equal(entries.length, 30, '问候语应保持原有 30 条，只改语气不改信息量')
  for (const stiff of ['别急着', '重要的是', '面试考察的是', '效果胜过']) {
    assert.ok(!pool.includes(stiff), `问候语仍含生硬表达「${stiff}」`)
  }
  assert.ok(pool.includes('更近一步啦'), '未体现更亲切的语气')

  const home = read('src/pages/home/index.tsx')
  for (const token of ['dateLine', 'greetingText', 'styles.title', 'description', 'todayValue', 'todayLabel']) {
    assert.ok(home.includes(token), `Hero 丢失信息节点 ${token}`)
  }
  assert.ok(home.includes('heroGlow'), 'Hero 缺少柔光装饰')
  assert.ok(home.includes('statDivider'), 'Hero 缺少统计分隔')

  const style = read('src/pages/home/index.module.scss')
  assert.ok(style.includes('radial-gradient'), '柔光未使用径向渐变，仍是过时硬边圆')
  assert.ok(style.includes('border-radius: 24px'), 'Hero 圆角未更新')
  assert.ok(style.includes('border-radius: 999px'), '日期胶囊未更新')
})

test('主色实心背景统一使用 on-primary 文字色，浅色主色配深字', () => {
  const themes = read('src/theme/themes.ts')
  assert.ok(themes.includes("'--on-primary': string"), '主题契约缺少 on-primary token')
  // 护眼/酷炫/海洋/雾砂/清新夜间主色为浅色，必须配深色字，否则表头与按钮白字看不清
  const minimalDark = themes.match(/const minimalDark[\s\S]*?'--on-primary': '(#[0-9A-Fa-f]{6})'/)?.[1]
  const coolDark = themes.match(/const coolDark[\s\S]*?'--on-primary': '(#[0-9A-Fa-f]{6})'/)?.[1]
  const oceanDark = themes.match(/const oceanDark[\s\S]*?'--on-primary': '(#[0-9A-Fa-f]{6})'/)?.[1]
  const sandDark = themes.match(/const sandDark[\s\S]*?'--on-primary': '(#[0-9A-Fa-f]{6})'/)?.[1]
  const freshDark = themes.match(/const freshDark[\s\S]*?'--on-primary': '(#[0-9A-Fa-f]{6})'/)?.[1]
  const brightness = (hex) => {
    const r = parseInt(hex.slice(1, 3), 16)
    const g = parseInt(hex.slice(3, 5), 16)
    const b = parseInt(hex.slice(5, 7), 16)
    return (r + g + b) / 3
  }
  assert.ok(brightness(minimalDark) < 80, `护眼夜间 on-primary ${minimalDark} 不够深`)
  assert.ok(brightness(coolDark) < 80, `酷炫夜间 on-primary ${coolDark} 不够深`)
  assert.ok(brightness(oceanDark) < 80, `海洋夜间 on-primary ${oceanDark} 不够深`)
  assert.ok(brightness(sandDark) < 80, `雾砂夜间 on-primary ${sandDark} 不够深`)
  assert.ok(brightness(freshDark) < 80, `清新夜间 on-primary ${freshDark} 不够深`)

  const app = read('src/app.scss')
  assert.equal((app.match(/--on-primary:/g) || []).length, 12, '十二套主题未全部声明 on-primary')
  const shared = read('src/styles/interactions.scss')
  assert.ok(shared.includes('color: var(--on-primary, #ffffff)'), '主按钮未使用 on-primary')
  const table = read('src/components/knowledge/AnswerContent.module.scss')
  assert.ok(table.includes('color: var(--on-primary, #ffffff)'), '表头未使用 on-primary')
  // 所有主色实心底 + 写死白字的组合都应收敛为 token
  for (const file of [
    'src/pages/mine/index.module.scss',
    'src/pages/help/index.module.scss',
    'src/pages/favorites/index.module.scss',
    'src/pages/category/index.module.scss',
    'src/pages/categories/index.module.scss',
    'src/pages/admin/admin.module.scss',
    'src/pages/entry/index.module.scss',
    'src/components/layout/AppShell.module.scss'
  ]) {
    const text = read(file)
    const pairs = text.match(/background:\s*var\(--primary[^;]*;\s*color:\s*#[fF]{3,6}/g) || []
    assert.equal(pairs.length, 0, `${file} 仍有主色底写死白字`)
  }
})

test('详情页标题字体统一字阶，元信息不重复，表头英文不拆词', () => {
  const page = read('src/pages/entry/index.tsx')
  // 元信息块只能出现一次：改造中误留重复，会导致页面出现两行相同信息
  const metaCount = (page.match(/className=\{styles\.meta\}/g) || []).length
  assert.equal(metaCount, 1, `详情页元信息块重复 ${metaCount} 次`)
  const style = read('src/pages/entry/index.module.scss')
  const titleBlock = style.match(/\.title \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(titleBlock.includes('@include ui.type-page'), '标题未使用统一页面标题字阶')
  assert.ok(titleBlock.includes('font-family: var(--font-family)'), '标题未绑定全局字体族')
  assert.ok(titleBlock.includes('color: var(--qa-text'), '标题颜色未定义')
  const answerStyle = read('src/components/knowledge/AnswerContent.module.scss')
  assert.ok(answerStyle.includes('overflow-wrap: break-word'), '表格单元格未用 overflow-wrap，英文会被拆词')
  assert.ok(!answerStyle.includes('word-break: break-word'), '表格仍用 word-break 强制拆开英文单词')
  assert.ok(answerStyle.includes('min-width: 120px'), '表格列宽不足以容纳技术术语')
})

test('详情页标题独占整行，宽表格提供横滑提示', () => {
  const entry = read('src/pages/entry/index.tsx')
  assert.ok(!entry.includes('titleRow'), '标题仍与按钮同行，长标题会被挤压')
  assert.ok(entry.includes('<Text className={styles.title}>'), '标题未独立成行')
  assert.ok(entry.includes('className={styles.titleActions}'), '操作按钮未独立成组')
  const entryStyle = read('src/pages/entry/index.module.scss')
  const titleBlock = entryStyle.match(/\.title \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(!titleBlock.includes('flex: 1'), '标题仍参与 flex 压缩')
  const actionsBlock = entryStyle.match(/\.titleActions \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(actionsBlock.includes('justify-content: flex-end'), '操作按钮未右对齐')

  const answer = read('src/components/knowledge/AnswerContent.tsx')
  assert.ok(answer.includes('tableHint'), '宽表格缺少横滑提示')
  assert.ok(answer.includes('headers.length >= 3'), '未判定宽表格')
  const answerStyle = read('src/components/knowledge/AnswerContent.module.scss')
  assert.ok(answerStyle.includes('min-width: 120px'), '表格列宽应容纳英文技术术语')
})

test('护眼主题使用低蓝光豆绿而非黑色，四处配色同步', () => {
  const themes = read('src/theme/themes.ts')
  const lightPrimary = themes.match(/const minimalLight[\s\S]*?'--primary': '(#[0-9A-Fa-f]{6})'/) ?.[1]
  const darkPrimary = themes.match(/const minimalDark[\s\S]*?'--primary': '(#[0-9A-Fa-f]{6})'/) ?.[1]
  assert.ok(lightPrimary && darkPrimary, '护眼主题缺少主色定义')
  for (const [label, color] of [['日间', lightPrimary], ['夜间', darkPrimary]]) {
    const red = parseInt(color.slice(1, 3), 16)
    const green = parseInt(color.slice(3, 5), 16)
    assert.ok(green > red + 20, `护眼主题${label}主色 ${color} 不是绿色系`)
    assert.notEqual(color.toUpperCase(), '#111827', '护眼主题仍使用墨灰主色')
    assert.notEqual(color.toUpperCase(), '#71717A', '护眼主题仍使用冷灰主色')
  }
  const app = read('src/app.scss')
  assert.ok(app.includes('--primary: #2f6f5e'), '全局样式未同步护眼日间主色')
  assert.ok(app.includes('--primary: #7fc4a8'), '全局样式未同步护眼夜间主色')
  const icons = read('scripts/generate-menu-icons.mjs')
  assert.ok(icons.includes("primary: '#2F6F5E'"), '图标色板未同步护眼日间主色')
  assert.ok(icons.includes("primary: '#7FC4A8'"), '图标色板未同步护眼夜间主色')
  const spec = read('docs/ui-design-spec.md')
  assert.ok(spec.includes('#2F6F5E') && spec.includes('护眼豆绿系'), '设计规范配色未同步')
  const faq = read('src/mock/help-data.ts')
  assert.ok(faq.includes('低蓝光豆绿风格'), '帮助 FAQ 描述未同步')
})

test('我的页外观面板：文案与对齐细节符合规范', () => {
  const themes = read('src/theme/themes.ts')
  // minimal 仅改显示文案，内部 key 保持不变，避免已有持久化配置失效
  assert.ok(themes.includes("{ name: 'minimal', label: '护眼' }"), 'minimal 主题显示文案未改为护眼')
  assert.ok(!themes.includes("{ name: 'minimal', label: '简洁' }"), 'minimal 主题仍保留旧文案')

  const mine = read('src/pages/mine/index.module.scss')
  // sectionTitle 不带 margin-bottom，否则 flex 居中时文字相对图标上移
  const titleBlock = mine.match(/\.sectionTitle \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(!titleBlock.includes('margin-bottom'), '区块标题仍带 margin-bottom，影响与图标对齐')
  // 风格 chip 显式 gap，控制色点与文字间距
  const chipBlock = mine.match(/\.themeChip \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(chipBlock.includes('gap: 6px'), '风格 chip 缺少色点与文字的显式间距')
  // 组合预览需保持紧凑，避免在小屏与平板上占用过多纵向空间
  const previewSurface = mine.match(/\.previewSurface \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(previewSurface.includes('padding: 10px 12px'), '预览卡片内边距未压缩')
  const previewDot = mine.match(/\.previewDot \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(previewDot.includes('width: 10px') && previewDot.includes('height: 10px'), '预览圆点未缩小')
})
