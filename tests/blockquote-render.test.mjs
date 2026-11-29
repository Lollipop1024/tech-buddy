// 块引用渲染契约测试：> 前缀在展示层解析为引用块，不暴露给读者。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('AnswerContent 解析器识别 > 引用并去掉前缀', () => {
  const source = read('src/components/knowledge/AnswerContent.tsx')
  assert.ok(source.includes("'quote'"), '片段类型缺少 quote')
  assert.ok(source.includes('/^>\\s?(.*)$/'), '未识别 > 引用前缀')
  assert.ok(source.includes("kind: 'quote'"), '未生成 quote 片段')
  // 前缀只应在解析时剥离，不应在渲染时把 > 拼回去
  const quoteCase = source.match(/case 'quote':[\s\S]*?\n          \}/)?.[0] ?? ''
  assert.ok(!quoteCase.includes("'> '"), '渲染层不应再输出 > 字符')
  assert.ok(quoteCase.includes('piece.text.split'), '引用块未按行渲染')
})

test('连续引用行合并为一个片段', () => {
  const source = read('src/components/knowledge/AnswerContent.tsx')
  assert.ok(source.includes('quoteLines'), '未收集连续引用行')
  assert.ok(source.includes('quoteLines.join'), '连续引用行未合并为单个片段')
  assert.ok(source.includes('quoteLines.push'), '未继续合并下一行引用')
})

test('引用块样式复用主题变量', () => {
  const style = read('src/components/knowledge/AnswerContent.module.scss')
  const quote = style.match(/\.quote \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(quote.includes('border-left: 3px solid var(--primary'), '缺少左侧主色竖线')
  assert.ok(quote.includes('background: var(--primary-soft'), '缺少浅主色底')
  const line = style.match(/\.quoteLine \{[\s\S]*?\}/)?.[0] ?? ''
  assert.ok(line.includes('font-size: 13px'), '引用字号未在统一字阶内')
})

test('数据模型文档已登记引用块语义', () => {
  const doc = read('docs/data-model.md')
  assert.ok(doc.includes('`> 文本` → 引用块'), '文档未登记引用块')
  assert.ok(doc.includes('连续 `>` 行合并'), '文档未说明连续行合并')
  assert.ok(doc.includes('原文 answer 仍逐字保留'), '文档未说明原文不改')
})
