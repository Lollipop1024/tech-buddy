// 文档结构规范的可执行守卫：docs/content-authoring-spec.md 的约束必须能被机器验证。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { validateDocument } from '../scripts/validate-content-docs.mjs'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

/** part profile：与 sources.json 中前端/后端/场景一致 */
const partProfile = {
  headingLevel: 1,
  pattern: '^第(?<order>[一二三四五六七八九十百]+)部分[：:](?<title>.+?)(?:（(?<timeBudget>[^）]+)）)?$',
  entryLevel: 2,
  entryPattern: '^(?:\\d+[.、](?!\\d)\\s*)?(?<title>.+)$',
  entryQuestionOnly: true
}

/** chapter profile：与 sources.json 中 AI 主手册一致 */
const chapterProfile = {
  headingLevel: 2,
  pattern: '^(?<order>[一二三四五六七八九十百]+)、(?<title>.+?)(?:（(?<tier>Tier\\s*\\d+)）)?$',
  entryLevel: 3,
  entryPattern: '^(?<index>\\d+(?:\\.\\d+)+)\\s*(?<title>.+)$',
  entryQuestionOnly: false
}

const partConfig = { file: 'fixture.md', directionId: 'frontend', profile: 'part' }
const chapterConfig = { file: 'fixture.md', directionId: 'ai', profile: 'chapter' }

/** 合规的 part 型最小文档 */
const validPart = [
  '# 前端面试题',
  '',
  '---',
  '',
  '# 第一部分：Vue前端（10-15分钟）',
  '',
  '## 1. Vue的生命周期钩子？',
  '',
  '**答案：**',
  '',
  '创建阶段：beforeCreate → created。',
  '',
  '::: followup {title="为什么 mounted 才能操作 DOM？"}',
  'mounted 阶段 DOM 已挂载完成。',
  ':::',
  '',
  '---'
].join('\n')

test('规范模板中的 part 型文档通过全部校验', () => {
  assert.deepEqual(validateDocument(partConfig, partProfile, validPart), [])
})

test('章节标题不符合 profile 正则时定位到具体行，文件标题与目录标题不误报', () => {
  const issues = validateDocument(
    partConfig,
    partProfile,
    [
      '# 前端面试题',
      '',
      '## 三大方向速查表',
      '',
      '# 第一部分：Vue前端',
      '',
      '## 1. 生命周期？',
      '',
      '正文',
      '',
      '# 一、错误的章节写法'
    ].join('\n')
  )
  assert.ok(issues.some((item) => item.level === 'warn' && item.line === 11 && item.message.includes('章节标题不匹配')))
  assert.equal(issues.length, 1, '文件标题与未进入章节前的目录标题不算结构错误')
})

test('问答型 profile 的非问句标题按解析器口径告警而非报错', () => {
  const text = ['# 第一部分：Vue前端', '', '## 1. Vue生命周期'].join('\n')
  const issues = validateDocument(partConfig, partProfile, text)
  assert.ok(issues.some((item) => item.level === 'warn' && item.message.includes('不会识别为题目')))
  assert.ok(!issues.some((item) => item.level === 'error'), '解析器会跳过该标题，不应误报为结构错误')
})

test('追问块未闭合、未知类型与 meta 异常均报错', () => {
  const unclosed = ['# 第一部分：Vue前端', '', '## 1. 生命周期？', '', '正文', '', '::: followup {title="追问？"}', '答案'].join('\n')
  assert.ok(validateDocument(partConfig, partProfile, unclosed).some((item) => item.message.includes('未闭合')))

  const unknown = ['# 第一部分：Vue前端', '', '## 1. 生命周期？', '', '正文', '', '::: brand-new {title="新类型"}', '内容', ':::'].join('\n')
  assert.ok(validateDocument(partConfig, partProfile, unknown).some((item) => item.message.includes('未登记的块类型')))

  const badMeta = ['# 第一部分：Vue前端', '', '## 1. 生命周期？', '', '正文', '', '::: followup {}', '内容', ':::'].join('\n')
  assert.ok(validateDocument(partConfig, partProfile, badMeta).some((item) => item.message.includes('缺少必填属性 title')))
})

test('旧追问写法是警告；题型字段与空正文是错误', () => {
  const legacy = ['# 第一部分：Vue前端', '', '## 1. 生命周期？', '', '正文', '', '#### 追问：为什么？', '答案'].join('\n')
  const legacyIssues = validateDocument(partConfig, partProfile, legacy)
  assert.ok(legacyIssues.some((item) => item.level === 'warn' && item.message.includes('旧的追问写法')))

  const quiz = ['# 第一部分：Vue前端', '', '## 1. 生命周期？', '', '**options**：A/B'].join('\n')
  assert.ok(validateDocument(partConfig, partProfile, quiz).some((item) => item.message.includes('禁止的题型字段')))

  const empty = ['# 第一部分：Vue前端', '', '## 1. 生命周期？'].join('\n')
  assert.ok(validateDocument(partConfig, partProfile, empty).some((item) => item.message.includes('没有正文')))
})

test('围栏内的标记与标题不参与结构校验', () => {
  const text = [
    '# 第一部分：Vue前端',
    '',
    '## 1. 生命周期？',
    '',
    '```js',
    '::: not-a-block',
    '### 1.1 看起来像标题',
    '```',
    '',
    '正文'
  ].join('\n')
  assert.deepEqual(validateDocument(partConfig, partProfile, text), [])
})

test('chapter 型多级编号与 Tier 章节通过校验', () => {
  const text = [
    '# AI 手册',
    '',
    '## 一、智能体基础（Tier 1）',
    '',
    '### 1.1 什么是 Agent',
    '',
    '- 定义：自主循环',
    '',
    '::: followup {title="与 Workflow 的区别？", level=1}',
    '控制流由谁掌握。',
    ':::',
    '',
    '### 1.2 ReAct 范式',
    '',
    'Thought → Action → Observation'
  ].join('\n')
  assert.deepEqual(validateDocument(chapterConfig, chapterProfile, text), [])
})

test('规范文档、校验器与 npm 脚本形成闭环', () => {
  const spec = read('docs/content-authoring-spec.md')
  const validator = read('scripts/validate-content-docs.mjs')
  const pkg = JSON.parse(read('package.json'))
  assert.ok(spec.includes('::: followup {title='), '规范缺少追问块写法模板')
  assert.ok(spec.includes('一致性约束机制'), '规范缺少协作约束章节')
  assert.ok(spec.includes('为什么这套结构在通用 Markdown 中不常见'), '规范缺少结构差异分析')
  assert.ok(validator.includes('export function validateDocument'), '校验器未导出可测试函数')
  assert.equal(pkg.scripts['content:validate'], 'node scripts/validate-content-docs.mjs')
})
