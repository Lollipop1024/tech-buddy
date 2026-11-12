import assert from 'node:assert'
import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { QUESTION_SCHEMA, validateQuestionItem, parseDocument } =
  require('../scripts/parser-core.cjs')
const questionActions = require('../cloudfunctions/admin/actions/question.js')
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('契约：5 类家族样例产出的题目全部通过 validateQuestionItem', () => {
  const samples = [
    ['# 第一部分\n## 1. HashMap原理？\n答：数组。\n', 'A-java.md'],
    ['### Q1. 什么是 ReAct？\n- **参考要点**：推理+行动。\n', 'A-ai.md'],
    ['## 第1章 基础\n### 🔥 第1章高频追问\n**Q1：何时停？**\n参考答：护栏。\n', 'A-book.md'],
    ['### ⚠️ 易错陷阱\n- 把 ReAct 说成 CoT\n', 'A-trap.md'],
    ['## 一、技术点\n### A. 技术深度拆解\n#### 1. 整体架构\n正文。\n', 'A-resume.md']
  ]
  let count = 0
  for (const [md, fileName] of samples) {
    for (const q of parseDocument(md, { fileName }).questions) {
      const check = validateQuestionItem(q)
      assert.strictEqual(check.valid, true, `${fileName}: ${check.errors.join(', ')}`)
      count += 1
    }
  }
  assert.ok(count > 0)
})

test('契约：必填缺失 / 枚举越界 / 数组类型错误 / 空标题均被拒绝', () => {
  const base = parseDocument('## 1. 正常题目？\n答：好。\n', {
    fileName: 'A-contract.md'
  }).questions[0]
  assert.strictEqual(validateQuestionItem(base).valid, true)
  assert.strictEqual(validateQuestionItem({ ...base, id: undefined }).valid, false)
  assert.strictEqual(validateQuestionItem({ ...base, kind: 'unknown' }).valid, false)
  assert.strictEqual(validateQuestionItem({ ...base, status: 'pending' }).valid, false)
  assert.strictEqual(validateQuestionItem({ ...base, tags: 'not-array' }).valid, false)
  assert.strictEqual(validateQuestionItem({ ...base, title: '  ' }).valid, false)
  assert.strictEqual(validateQuestionItem(null).valid, false)
})

test('契约：前端 QuestionItem 必填字段覆盖云端 QUESTION_SCHEMA.required', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/types/domain.ts'), 'utf8')
  const body = src.match(/export interface QuestionItem \{([\s\S]*?)\n\}/)[1]
  const tsRequired = [...body.matchAll(/^\s*(\w+)\s*:/gm)].map((m) => m[1])
  for (const field of QUESTION_SCHEMA.required) {
    assert.ok(tsRequired.includes(field), `TS QuestionItem 缺少云端必填字段 ${field}`)
  }
})

test('契约：云函数字段白名单与枚举约束一致', () => {
  assert.ok(questionActions.QUESTION_PATCH_KEYS.includes('kind'))
  assert.ok(questionActions.QUESTION_PATCH_KEYS.includes('status'))
  assert.ok(!questionActions.QUESTION_PATCH_KEYS.includes('docId'))
  assert.ok(!questionActions.QUESTION_PATCH_KEYS.includes('_openid'))
  const optional = ['section', 'answer', 'options', 'answerKeys', 'difficulty']
  for (const field of questionActions.PUBLIC_FIELDS) {
    assert.ok(
      QUESTION_SCHEMA.required.includes(field) || optional.includes(field),
      `PUBLIC_FIELDS 出现未知字段 ${field}`
    )
  }
  assert.strictEqual(QUESTION_SCHEMA.enums.status.includes('draft'), true)
})
