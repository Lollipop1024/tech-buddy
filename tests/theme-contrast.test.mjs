import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

/**
 * 主题令牌守卫：防止色值在多处漂移、防止弱文字在浅底上跌破 WCAG AA。
 *
 * 为什么需要它：主题色同时存在于 themes.ts（TS 注册表）、app.scss（运行时 CSS 变量）、
 * styles/design.scss（遗留 rpx 色板）与 generate-menu-icons.mjs（预着色图标色板）。
 * 手工同步四处极易遗漏，曾出现文档声称弱文字 ≥4.5:1、实际仅 2.54:1 的情况。
 */
const root = process.cwd()
const themesTs = readFileSync(join(root, 'src', 'theme', 'themes.ts'), 'utf8')
const appScss = readFileSync(join(root, 'src', 'app.scss'), 'utf8')
const designScss = readFileSync(join(root, 'src', 'styles', 'design.scss'), 'utf8')
const iconScript = readFileSync(join(root, 'scripts', 'generate-menu-icons.mjs'), 'utf8')

const THEMES = ['cartoon', 'minimal', 'cool', 'ocean', 'sand', 'fresh']
const MODES = ['light', 'dark']
const TEXT_VARS = ['--text', '--text-sub', '--text-weak']
const BACKGROUNDS = ['--surface', '--bg', '--surface-2']
const AA_TEXT = 4.5
/** 图形元素（热力条、状态描边）的非文本对比度门槛 */
const AA_NON_TEXT = 3

/**
 * 从 themes.ts 的某个主题/模式块中取出全部十六进制令牌。
 * @param {string} theme - 主题名，如 cartoon
 * @param {string} mode - light / dark
 * @returns {Map<string, string>} 变量名 → 大写十六进制色值
 */
function themeVars(theme, mode) {
  const blockName = `${theme}${mode === 'light' ? 'Light' : 'Dark'}`
  const block = themesTs.match(new RegExp(`const ${blockName}: ThemeVars = \\{([\\s\\S]*?)\\n\\}`))
  assert.ok(block, `找不到主题块 ${blockName}`)
  const vars = new Map()
  for (const match of block[1].matchAll(/'(--[\w-]+)':\s*'(#[0-9A-Fa-f]{6})'/g)) {
    vars.set(match[1], match[2].toUpperCase())
  }
  return vars
}

/**
 * 从 app.scss 的 .theme-x.mode 块中取出全部十六进制变量。
 * @param {string} theme - 主题名
 * @param {string} mode - light / dark
 * @returns {Map<string, string>} 变量名 → 大写十六进制色值
 */
function scssVars(theme, mode) {
  const block = appScss.match(new RegExp(`\\.theme-${theme}\\.${mode}\\s*\\{([\\s\\S]*?)\\n\\}`))
  assert.ok(block, `找不到 app.scss 主题块 ${theme}/${mode}`)
  const vars = new Map()
  for (const match of block[1].matchAll(/(--[\w-]+):\s*(#[0-9A-Fa-f]{6})\b/g)) {
    vars.set(match[1], match[2].toUpperCase())
  }
  return vars
}

/**
 * 计算 WCAG 相对亮度。
 * @param {string} hex - 六位十六进制色值
 * @returns {number} 0~1 的相对亮度
 */
function luminance(hex) {
  const channels = [0, 2, 4].map((index) => parseInt(hex.slice(index + 1, index + 3), 16) / 255)
  const linear = channels.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

/**
 * 计算两色的 WCAG 对比度。
 * @param {string} foreground - 前景色
 * @param {string} background - 背景色
 * @returns {number} 1~21 的对比度，保留两位小数
 */
function contrast(foreground, background) {
  const first = luminance(foreground)
  const second = luminance(background)
  return Math.round(((Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)) * 100) / 100
}

test('themes.ts 与 app.scss 的十六进制令牌逐项一致', () => {
  for (const theme of THEMES) {
    for (const mode of MODES) {
      const source = themeVars(theme, mode)
      const runtime = scssVars(theme, mode)
      for (const [name, value] of source) {
        assert.equal(runtime.get(name), value, `${theme}/${mode} 的 ${name} 在 app.scss 中不一致`)
      }
    }
  }
})

test('三档文字在 surface/bg/surface-2 上均达到 4.5:1', () => {
  for (const theme of THEMES) {
    for (const mode of MODES) {
      const vars = themeVars(theme, mode)
      for (const textVar of TEXT_VARS) {
        for (const backgroundVar of BACKGROUNDS) {
          const value = contrast(vars.get(textVar), vars.get(backgroundVar))
          assert.ok(
            value >= AA_TEXT,
            `${theme}/${mode} 的 ${textVar} 在 ${backgroundVar} 上对比度仅 ${value}:1`
          )
        }
      }
    }
  }
})

test('实心主色按钮的 on-primary 文字达到 4.5:1', () => {
  for (const theme of THEMES) {
    for (const mode of MODES) {
      const vars = themeVars(theme, mode)
      const value = contrast(vars.get('--on-primary'), vars.get('--primary'))
      assert.ok(value >= AA_TEXT, `${theme}/${mode} 的 on-primary 对比度仅 ${value}:1`)
    }
  }
})

test('阅读日历三档热力色逐档增强且对卡片表面达到 3:1', () => {
  const heatVars = ['--heat-1', '--heat-2', '--heat-3']
  for (const theme of THEMES) {
    for (const mode of MODES) {
      const vars = themeVars(theme, mode)
      const values = heatVars.map((name) => contrast(vars.get(name), vars.get('--surface')))
      for (const [index, value] of values.entries()) {
        assert.ok(
          value >= AA_NON_TEXT,
          `${theme}/${mode} 的 ${heatVars[index]} 对 surface 仅 ${value}:1`
        )
      }
      assert.ok(
        values[0] < values[1] && values[1] < values[2],
        `${theme}/${mode} 的热力档位未逐档增强：${values.join('/')}`
      )
    }
  }
})

test('图标生成器与遗留色板的弱文字色与主题注册表一致', () => {
  const muted = designScss.match(/\$muted:\s*(#[0-9A-Fa-f]{6})/)
  assert.ok(muted, 'design.scss 缺少 $muted')
  assert.equal(muted[1].toUpperCase(), themeVars('cartoon', 'light').get('--text-weak'))

  for (const theme of THEMES) {
    for (const mode of MODES) {
      const entry = iconScript.match(
        new RegExp(`'${theme}-${mode}':\\s*\\{\\s*primary:\\s*'(#[0-9A-Fa-f]{6})',\\s*muted:\\s*'(#[0-9A-Fa-f]{6})'`)
      )
      assert.ok(entry, `图标生成器缺少 ${theme}/${mode} 色板`)
      const vars = themeVars(theme, mode)
      assert.equal(entry[1].toUpperCase(), vars.get('--primary'), `${theme}/${mode} primary 不一致`)
      assert.equal(entry[2].toUpperCase(), vars.get('--text-weak'), `${theme}/${mode} muted 不一致`)
    }
  }
})
