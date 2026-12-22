// 表头内联代码可读性契约。
//
// 复现的真实问题：表格表头 `Vue 2（Object.defineProperty）` / `Vue 3（Proxy）` 中的行内代码
// 复用了正文的 .inlineCode（浅灰底 + 洋红字），压在 --primary 实心表头上对比度趋近于零，
// 用户看到「表格中字体看不清」。
//
// 真机二次反馈「重新编译后还是一样看不清」：放大后长代码中间被白块涂抹。
// 根因是表头内带 background + padding + border-radius 的嵌套 <text> 胶囊在长英文单词上
// 渲染错位/与邻列重叠。最终修复：表头行内代码改用 --on-primary 纯文字加粗 + 下划线，
// 并让列宽不收缩（flex-shrink:0），彻底避开背景胶囊与溢出重叠两个不稳定因素。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('renderInline 支持表头上下文并切换行内标记样式', () => {
  const source = read('src/components/knowledge/AnswerContent.tsx')
  assert.match(source, /function renderInline\(text: string, keyPrefix: string, onHeader = false\)/, 'renderInline 未支持表头上下文')
  assert.match(source, /renderInline\(header, `\$\{key\}-h\$\{headerIndex\}`, true\)/, '表头单元格未传入 onHeader')
  assert.ok(source.includes('onHeader ? styles.boldOnHeader : styles.bold'), '表头粗体未切换样式')
  assert.ok(source.includes('onHeader ? styles.inlineCodeOnHeader : styles.inlineCode'), '表头行内代码未切换样式')
  assert.ok(source.includes('onHeader ? styles.linkOnHeader : styles.link'), '表头链接未切换样式')
})

test('表头行内代码用 --on-primary 纯文字下划线，不带背景胶囊', () => {
  const style = read('src/components/knowledge/AnswerContent.module.scss')
  const onHeader = style.match(/\.inlineCodeOnHeader \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(onHeader, '缺少 .inlineCodeOnHeader 样式')
  assert.ok(onHeader.includes('var(--on-primary'), '表头代码未沿用 --on-primary 文字色')
  assert.ok(onHeader.includes('text-decoration: underline'), '表头代码缺少下划线标识')
  // 关键：不能有 background / padding / border-radius —— 它们在真机上会把长代码涂抹糊掉
  assert.ok(!onHeader.includes('background'), '表头代码仍带背景，真机长代码会被涂抹')
  assert.ok(!onHeader.includes('padding'), '表头代码仍带 padding 胶囊')
  assert.ok(!onHeader.includes('border-radius'), '表头代码仍带圆角胶囊')
})

test('表头粗体与链接沿用 --on-primary，避免深色字压在深色表头上', () => {
  const style = read('src/components/knowledge/AnswerContent.module.scss')
  const bold = style.match(/\.boldOnHeader \{[\s\S]*?\}/)?.[0] ?? ''
  const link = style.match(/\.linkOnHeader \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(bold.includes('var(--on-primary'), '表头粗体未沿用 --on-primary')
  assert.ok(link.includes('var(--on-primary'), '表头链接未沿用 --on-primary')
})

test('列宽不收缩且允许表头换行，避免长表头溢出压到邻列', () => {
  const style = read('src/components/knowledge/AnswerContent.module.scss')
  const cell = style.match(/\.tableHeadCell,\s*\.tableCell \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(cell.includes('flex: 1 0 180px'), '列宽需不收缩（flex-shrink:0），避免长表头压到邻列')
  assert.ok(!cell.includes('flex: 1 1 0'), '列仍允许收缩，长表头会溢出重叠')
  const head = style.match(/\.tableHeadCell \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(head.includes('white-space: pre-wrap'), '表头应允许换行，不再整行 nowrap 溢出')
})

test('app.scss 不再残留无用的表头胶囊配色变量', () => {
  const app = read('src/app.scss')
  assert.ok(!app.includes('--table-head-code-bg'), '残留无用的 --table-head-code-bg')
  assert.ok(!app.includes('--table-head-code-color'), '残留无用的 --table-head-code-color')
})

test('真实数据里的表头确实含行内代码，命中该修复路径', () => {
  const bundle = path.join(root, 'scripts/_gen/catalog-index.json')
  if (!fs.existsSync(bundle)) return
  const data = JSON.parse(fs.readFileSync(bundle, 'utf8'))
  const target = (data.entries || []).find((e) => e.title.includes('响应式原理'))
  assert.ok(target, '缺少响应式原理条目')
  const headerLine = (target.answer || '').split(/\r?\n/).find((l) => l.startsWith('| 维度'))
  assert.ok(headerLine, '缺少表头行')
  assert.ok(headerLine.includes('`Object.defineProperty`') && headerLine.includes('`Proxy`'), '表头行内代码形态不符')
})
