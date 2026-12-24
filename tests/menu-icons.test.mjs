import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const root = process.cwd()
const imagesDir = join(root, 'src', 'assets', 'images')
const themesTs = readFileSync(join(root, 'src', 'theme', 'themes.ts'), 'utf8')
const iconModule = readFileSync(join(root, 'src', 'assets', 'menu-icons.ts'), 'utf8')
const themeIcon = readFileSync(join(root, 'src', 'components', 'design', 'ThemeIcon.tsx'), 'utf8')

const THEMES = ['cartoon', 'minimal', 'cool', 'ocean', 'sand', 'fresh']
const MODES = ['light', 'dark']
const STATES = ['active', 'inactive']
const MENU_ICONS = [
  'home', 'bookopen', 'bookmark', 'circleuser', 'history',
  'grid', 'circlehelp', 'settings', 'search', 'circlealert', 'arrowleft'
]
const DIRECTIONS = ['frontend', 'backend', 'ai', 'scenario']

/**
 * 从 themes.ts 提取指定主题/模式/变量名的色值。
 * themes.ts 结构固定（const <theme><Mode>: ThemeVars = { '--primary': '#xxx', ... }），
 * 用正则在对应块内查找即可，避免引入 TS 运行时依赖。
 */
function colorOf(theme, mode, variable) {
  const blockName = `${theme}${mode === 'light' ? 'Light' : 'Dark'}`
  const match = themesTs.match(new RegExp(`const ${blockName}: ThemeVars = \\{([\\s\\S]*?)\\n\\}`))
  assert.ok(match, `找不到主题块 ${blockName}`)
  const key = match[1].match(new RegExp(`'${variable}':\\s*'(#[0-9A-Fa-f]{6})'`))
  assert.ok(key, `${blockName} 缺少变量 ${variable}`)
  return key[1].toUpperCase()
}

/** 读取生成 SVG 的 stroke 颜色 */
function strokeOf(file) {
  const svg = readFileSync(join(imagesDir, file), 'utf8')
  const match = svg.match(/stroke="(#[0-9A-Fa-f]{6})"/)
  assert.ok(match, `${file} 缺少 stroke 色值`)
  return match[1].toUpperCase()
}

test('所有菜单图标的 12 主题模式 × 2 状态变体齐全', () => {
  for (const theme of THEMES) {
    for (const mode of MODES) {
      for (const name of MENU_ICONS) {
        for (const state of STATES) {
          const file = `mi-${name}-${theme}-${mode}-${state}.svg`
          assert.ok(existsSync(join(imagesDir, file)), `缺少图标变体 ${file}`)
        }
      }
    }
  }
})

test('所有方向图标的 12 主题模式变体齐全', () => {
  for (const theme of THEMES) {
    for (const mode of MODES) {
      for (const name of DIRECTIONS) {
        const file = `mi-dir-${name}-${theme}-${mode}.svg`
        assert.ok(existsSync(join(imagesDir, file)), `缺少方向图标 ${file}`)
      }
    }
  }
})

test('菜单图标色值与主题变量一致（active=--primary, inactive=--text-weak）', () => {
  for (const theme of THEMES) {
    for (const mode of MODES) {
      for (const name of MENU_ICONS) {
        for (const state of STATES) {
          const file = `mi-${name}-${theme}-${mode}-${state}.svg`
          const variable = state === 'active' ? '--primary' : '--text-weak'
          assert.equal(
            strokeOf(file), colorOf(theme, mode, variable),
            `${file} 的 stroke 与 ${variable} 不一致`
          )
        }
      }
    }
  }
})

test('方向图标色值与主题 --dir-* 变量一致', () => {
  for (const theme of THEMES) {
    for (const mode of MODES) {
      for (const name of DIRECTIONS) {
        const file = `mi-dir-${name}-${theme}-${mode}.svg`
        assert.equal(
          strokeOf(file), colorOf(theme, mode, `--dir-${name}`),
          `${file} 的 stroke 与 --dir-${name} 不一致`
        )
      }
    }
  }
})

test('图标统一风格：24×24 viewBox、1.8 线宽、round 端点', () => {
  const files = readdirSync(imagesDir).filter((f) => f.startsWith('mi-') && f.endsWith('.svg'))
  assert.ok(files.length > 0, '未生成任何菜单图标')
  for (const file of files) {
    const svg = readFileSync(join(imagesDir, file), 'utf8')
    assert.match(svg, /viewBox="0 0 24 24"/, `${file} viewBox 不统一`)
    assert.match(svg, /stroke-width="1\.8"/, `${file} 线宽不统一`)
    assert.match(svg, /stroke-linecap="round"/, `${file} 端点风格不统一`)
    assert.match(svg, /stroke-linejoin="round"/, `${file} 连接风格不统一`)
  }
})

test('图标资源集中管理：语义名与尺寸档位统一收敛', () => {
  assert.match(iconModule, /export function menuIcon\(/, '缺少语义图标路径入口')
  assert.match(iconModule, /export function directionIcon\(/, '缺少方向图标路径入口')
  assert.match(themeIcon, /ICON_SIZES/, 'ThemeIcon 未集中定义尺寸规范')
  for (const size of ['sm', 'md', 'lg', 'xl']) {
    assert.ok(themeIcon.includes(`${size}:`), `缺少尺寸档位 ${size}`)
  }
})
