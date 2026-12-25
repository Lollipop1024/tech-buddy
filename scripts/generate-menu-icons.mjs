/**
 * 统一菜单图标生成器
 *
 * 为什么需要它：微信小程序的 <Image> 加载 SVG 时，SVG 内部的 currentColor 不会继承
 * 页面 CSS 的 color，写死色的图标在切换主题 / 夜间模式时无法变色。因此把图标按
 * 「主题 × 模式 × 状态」预生成带具体颜色的 SVG 变体，由 ThemeIcon 组件按当前主题选图。
 *
 * 生成口径：
 *   · 统一 24×24 viewBox、stroke-width 1.8、round 端点/连接（线性图标一套风格）
 *   · 菜单/状态图标两态：active（主题 --primary）/ inactive（主题 --text-weak）
 *   · 方向图标单态：四方向各自 --dir-* 色
 *   · 色板必须与 src/theme/themes.ts 的取值一致（tests 里有契约校验）
 *
 * 用法：node scripts/generate-menu-icons.mjs
 * 输出：src/assets/images/mi-<语义名>-<主题>-<模式>-<状态>.svg
 */
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const targetDir = path.join(root, 'src', 'assets', 'images')

// ---- 图标 path 数据（24×24 网格，stroke 线性风格，与 Lucide 风格一致） ----
/** @type {Record<string, string[]>} 语义名 → 一组 path 的 d 属性 */
const ICON_PATHS = {
  home: ['M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z'],
  bookopen: [
    'M12 6.5C9.5 5 6.5 4.5 3 5v13c3.5-.5 6.5 0 9 1.5 2.5-1.5 5.5-2 9-1.5V5c-3.5-.5-6.5 0-9 1.5z',
    'M12 6.5v13'
  ],
  bookmark: ['M6.5 3.5h11a1 1 0 0 1 1 1V21l-6.5-4-6.5 4V4.5a1 1 0 0 1 1-1z'],
  circleuser: [
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
    'M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
    'M5.5 19.5a6.5 6.5 0 0 1 13 0'
  ],
  history: ['M3.5 12a8.5 8.5 0 1 0 2.5-6', 'M3.5 4v5h5', 'M12 7.5V12l3 2'],
  grid: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h6v6h-6z'],
  circlehelp: [
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
    'M9.5 9.2a2.5 2.5 0 1 1 4 2c-.9.6-1.5 1.2-1.5 2.6',
    'M12 17.3h.01'
  ],
  settings: [
    'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
    'M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 0 1-4 0v-.09A1.7 1.7 0 0 0 8.96 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 0 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.96a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 8.96 4.6 1.7 1.7 0 0 0 10 3.04V3a2 2 0 0 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87 1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 0 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15z'
  ],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M21 21l-4.35-4.35'],
  circlealert: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7.5v5.5', 'M12 16.5h.01'],
  // 来源：文档 + 书签，语义为「出处/原文出处」
  source: [
    'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z',
    'M14 3v5h5',
    'M9 13h6',
    'M9 17h4'
  ],
  // 返回：左箭头（Lucide arrow-left），用于自定义导航页的「返回上一页」
  arrowleft: ['M19 12H5', 'M12 19l-7-7 7-7'],
  // 进入：右箭头（Lucide arrow-right），用于列表行与「查看更多」链接的方向指示
  arrowright: ['M5 12h14', 'M12 5l7 7-7 7'],
  // 收起态：右尖括号（Lucide chevron-right），折叠面板未展开 / 行内进入指示
  chevronright: ['M9 6l6 6-6 6'],
  // 展开态：下尖括号（Lucide chevron-down），折叠面板已展开
  chevrondown: ['M6 9l6 6 6-6'],
  // 追加：加号（Lucide plus），用于「添加截图」等新增操作
  plus: ['M12 5v14', 'M5 12h14'],
  // 关闭：叉号（Lucide x），用于移除截图等取消操作
  x: ['M6 6l12 12', 'M18 6L6 18']
}

/** @type {Record<string, string[]>} 方向图标（单态，取 --dir-* 色） */
const DIRECTION_PATHS = {
  frontend: ['M12 3 3 8l9 5 9-5-9-5z', 'M3 13l9 5 9-5', 'M3 17l9 5 9-5'],
  backend: ['M13 2 4 14h7l-1 8 9-12h-7l1-8z'],
  ai: [
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
    'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z'
  ],
  scenario: [
    'M12 22c4.4 0 7.5-3 7.5-7 0-4.5-3.5-6.5-4.5-9.5-1.2 2.2-3 3.3-4.2 4.5C9.6 8.8 9.5 6.5 9.5 4.5 7 7 4.5 10 4.5 15c0 4 3.1 7 7.5 7z'
  ]
}

// ---- 主题色板：与 src/theme/themes.ts 的 --primary / --text-weak / --dir-* 同步 ----
const PALETTE = {
  'cartoon-light': {
    primary: '#4F46E5', muted: '#6B7380',
    dir: { frontend: '#4F46E5', backend: '#10B981', ai: '#7C3AED', scenario: '#F59E0B' }
  },
  'cartoon-dark': {
    primary: '#818CF8', muted: '#8A93B0',
    dir: { frontend: '#818CF8', backend: '#34D399', ai: '#A78BFA', scenario: '#FBBF24' }
  },
  'minimal-light': {
    primary: '#2F6F5E', muted: '#5F756A',
    dir: { frontend: '#2F6F5E', backend: '#059669', ai: '#7C3AED', scenario: '#B45309' }
  },
  'minimal-dark': {
    primary: '#7FC4A8', muted: '#89A294',
    dir: { frontend: '#7FC4A8', backend: '#34D399', ai: '#A78BFA', scenario: '#FBBF24' }
  },
  'cool-light': {
    primary: '#C026D3', muted: '#75678F',
    dir: { frontend: '#C026D3', backend: '#10B981', ai: '#7C3AED', scenario: '#F59E0B' }
  },
  'cool-dark': {
    primary: '#E879F9', muted: '#9A85AC',
    dir: { frontend: '#E879F9', backend: '#34D399', ai: '#A78BFA', scenario: '#FBBF24' }
  },
  'ocean-light': {
    primary: '#0369A1', muted: '#0369A1',
    dir: { frontend: '#0369A1', backend: '#059669', ai: '#7C3AED', scenario: '#D97706' }
  },
  'ocean-dark': {
    primary: '#38BDF8', muted: '#7DD3FC',
    dir: { frontend: '#38BDF8', backend: '#34D399', ai: '#A78BFA', scenario: '#FBBF24' }
  },
  'sand-light': {
    primary: '#78695C', muted: '#706559',
    dir: { frontend: '#78695C', backend: '#4F7A63', ai: '#7A6A8F', scenario: '#8A5E2A' }
  },
  'sand-dark': {
    primary: '#D7C3AC', muted: '#B0A291',
    dir: { frontend: '#D7C3AC', backend: '#7FCBA4', ai: '#C5B4D8', scenario: '#D9B36F' }
  },
  'fresh-light': {
    primary: '#0F766E', muted: '#0F766E',
    dir: { frontend: '#0F766E', backend: '#059669', ai: '#7C3AED', scenario: '#D97706' }
  },
  'fresh-dark': {
    primary: '#2DD4BF', muted: '#5EEAD4',
    dir: { frontend: '#2DD4BF', backend: '#34D399', ai: '#A78BFA', scenario: '#FBBF24' }
  }
}

/** 生成单个 SVG：统一风格属性，颜色由参数注入 */
function renderSvg(paths, color) {
  const strokes = paths.map((d) => `  <path d="${d}" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />`).join('\n')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none">\n${strokes}\n</svg>\n`
}

let count = 0
/** 本次应当存在的全部文件名；用于清理已移除主题遗留的 SVG */
const expected = new Set()
for (const [key, palette] of Object.entries(PALETTE)) {
  const [theme, mode] = key.split('-')
  // 菜单/状态图标：active 取主题主色，inactive 取弱色（夜间自动提亮）
  for (const [name, paths] of Object.entries(ICON_PATHS)) {
    for (const state of ['active', 'inactive']) {
      const file = `mi-${name}-${theme}-${mode}-${state}.svg`
      const color = state === 'active' ? palette.primary : palette.muted
      fs.writeFileSync(path.join(targetDir, file), renderSvg(paths, color), 'utf8')
      expected.add(file)
      count++
    }
  }
  // 方向图标：单态，取各方向色
  for (const [name, paths] of Object.entries(DIRECTION_PATHS)) {
    const file = `mi-dir-${name}-${theme}-${mode}.svg`
    fs.writeFileSync(path.join(targetDir, file), renderSvg(paths, palette.dir[name]), 'utf8')
    expected.add(file)
    count++
  }
}

// 主题被替换/删除后，旧变体若留在资源目录会白占主包体积且可能造成误引用，统一清理。
let removed = 0
for (const file of fs.readdirSync(targetDir)) {
  if (file.startsWith('mi-') && file.endsWith('.svg') && !expected.has(file)) {
    fs.unlinkSync(path.join(targetDir, file))
    removed++
  }
}
console.log(`[menu-icons] 已生成 ${count} 个图标到 ${path.relative(root, targetDir)}，清理旧主题残留 ${removed} 个`)
