// 输入框 box-sizing 契约：所有 width:100% 且带 padding/border 的输入框必须显式 border-box。
//
// 复现的真实 bug：专题页搜索框 width:100% + padding 0 12px，右侧溢出容器 ~24px。
// 根因：app.scss 的全局 box-sizing 规则选择器为 view/text/input 等，但小程序编译后
// 原生 input 组件不吃这类全局选择器（H5 端被改写为 .h5-input 类名，同样漏掉），
// content-box 下 padding 叠加在 100% 之外，输入框超出父容器。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

/**
 * 提取 SCSS 类块（含媒体查询内的嵌套块）。
 * @param {string} scss - SCSS 源码
 * @param {string} cls - 类名（如 '.search'）
 * @returns {string[]} 该类名所有样式块
 */
function classBlocks(scss, cls) {
  const blocks = []
  const re = new RegExp(`${cls.replace('.', '\\.')}\\s*\\{`, 'g')
  let m
  while ((m = re.exec(scss)) !== null) {
    let depth = 1
    let i = m.index + m[0].length
    while (depth > 0 && i < scss.length) {
      if (scss[i] === '{') depth += 1
      else if (scss[i] === '}') depth -= 1
      i += 1
    }
    blocks.push(scss.slice(m.index, i))
  }
  return blocks
}

/** 所有 width:100%（或依赖父宽拉伸）且带水平 padding 的输入框样式 */
const INPUT_STYLES = [
  ['src/pages/categories/index.module.scss', '.search'],
  ['src/pages/favorites/index.module.scss', '.search'],
  ['src/pages/help/index.module.scss', '.input'],
  ['src/pages/login/index.module.scss', '.input'],
  ['src/components/knowledge/EntryFeedbackDialog.module.scss', '.input']
]

test('全部 width:100% 输入框都显式声明 box-sizing: border-box', () => {
  const missing = []
  for (const [file, cls] of INPUT_STYLES) {
    const scss = read(file)
    const blocks = classBlocks(scss, cls)
    assert.ok(blocks.length > 0, `${file} 缺少 ${cls} 样式块`)
    for (const block of blocks) {
      const hasFullWidth = /width:\s*100%/.test(block) || /max-width:\s*100%/.test(block)
      const hasHPadding = /padding:[^;]*\d+px/.test(block)
      // 宽度撑满且带 padding 的输入块必须 border-box（或宽度本身不是 100%，如固定宽度可豁免）
      if (hasHPadding && /width:\s*100%/.test(block) && !/box-sizing:\s*border-box/.test(block)) {
        missing.push(`${file} ${cls}`)
      }
      void hasFullWidth
    }
  }
  assert.deepEqual(missing, [], `以下输入框缺 box-sizing: border-box，右侧会溢出容器：${missing.join(', ')}`)
})

test('回归样本：专题页搜索框含 border-box（复现截图溢出的位置）', () => {
  const block = classBlocks(read('src/pages/categories/index.module.scss'), '.search')[0] ?? ''
  assert.ok(block.includes('box-sizing: border-box'), '专题页搜索框缺 border-box')
  assert.ok(/width:\s*100%/.test(block), '搜索框应为撑满布局')
})

test('回归样本：收藏页搜索框含 border-box', () => {
  const block = classBlocks(read('src/pages/favorites/index.module.scss'), '.search')[0] ?? ''
  assert.ok(block.includes('box-sizing: border-box'), '收藏页搜索框缺 border-box')
})
