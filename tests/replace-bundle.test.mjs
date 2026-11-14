import assert from 'node:assert'
import test from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { replaceBundle } = require('../cloudfunctions/admin/actions/replaceBundle')
const shared = require('../scripts/_gen/shared.cjs')

/** 最小可测集合替身：支持 where/get/add/doc().update/remove */
function makeCollection(initial = []) {
  const records = initial.map((r) => ({ ...r }))
  const state = { added: [], updated: [], removed: [] }
  let filter = {}
  const api = {
    where(cond = {}) {
      filter = cond
      return api
    },
    limit() {
      return api
    },
    skip() {
      return api
    },
    async get() {
      const matched = records.filter((r) =>
        Object.entries(filter).every(([k, v]) => r[k] === v)
      )
      return { data: matched.map((r) => ({ ...r })) }
    },
    async add({ data }) {
      const rec = { ...data, _id: `new_${records.length + 1}` }
      records.push(rec)
      state.added.push(rec)
      return { _id: rec._id }
    },
    doc(id) {
      return {
        async update({ data }) {
          const rec = records.find((r) => r._id === id)
          if (rec) Object.assign(rec, data)
          state.updated.push({ _id: id, data })
        },
        async remove() {
          const i = records.findIndex((r) => r._id === id)
          if (i >= 0) {
            state.removed.push(records[i])
            records.splice(i, 1)
          }
        }
      }
    }
  }
  return { api, state, records }
}

/**
 * 用 shared 解析核心构造上传样本。
 * enhance=true（默认）：模拟真实上传链路——admin-tool 完成②生成练习题后的成品 Bundle。
 * enhance=false：保留解析产物里的占位题（method=placeholder），用于验证导出闸门拒绝。
 */
function makeBundle(md, docId = 'd1', enhance = true) {
  const { questions } = shared.parseDocument(md, { fileName: `${docId}.md`, docId })
  const bundle = shared.buildBundle({
    docId,
    sourceFile: `${docId}.md`,
    jobRole: 'Java全栈',
    markdown: md,
    questions,
    report: {}
  })
  return enhance ? shared.enhanceBundleQuizzes(bundle) : bundle
}

test('replaceBundle：整包写入——questions 填入 quiz、文档被登记且含整包 bundle', async () => {
  const docs = makeCollection()
  const questions = makeCollection()
  const bundle = makeBundle('## 1. 题一？\n答：一。\n## 2. 题二？\n答：二。', 'd1')
  const res = await replaceBundle({ bundle }, { docs: docs.api, questions: questions.api })

  assert.strictEqual(res.success, true)
  assert.strictEqual(res.data.added, 2)
  assert.strictEqual(res.data.removed, 0)
  assert.strictEqual(questions.records.length, 2)
  // 映射后保留题干与正确项文本
  assert.strictEqual(questions.records[0].question, '题一？')
  assert.strictEqual(questions.records[0].answer.length > 0, true)
  // 文档被登记且整包存储
  assert.strictEqual(docs.records.length, 1)
  assert.strictEqual(docs.records[0].docId, 'd1')
  assert.strictEqual(docs.records[0].status, 'uploaded')
  assert.strictEqual(docs.records[0].bundle.docId, 'd1')
})

test('replaceBundle：二次导入覆盖旧题（旧移除、新插入）', async () => {
  const docs = makeCollection()
  const questions = makeCollection()
  await replaceBundle(
    { bundle: makeBundle('## 1. 题一？\n答：一。\n', 'd1') },
    { docs: docs.api, questions: questions.api }
  )
  const res = await replaceBundle(
    { bundle: makeBundle('## 1. 题A？\n答：A。\n', 'd1') },
    { docs: docs.api, questions: questions.api }
  )
  assert.strictEqual(res.success, true)
  assert.strictEqual(res.data.removed, 1)
  assert.strictEqual(res.data.added, 1)
  assert.strictEqual(questions.records.length, 1)
  assert.strictEqual(questions.records[0].question, '题A？')
})

test('replaceBundle：非法 docId / 非法 bundle 被拒', async () => {
  const docs = makeCollection()
  const questions = makeCollection()
  assert.strictEqual(
    (await replaceBundle({ bundle: { docId: '../x' } }, { docs: docs.api, questions: questions.api })).success,
    false
  )
  assert.strictEqual(
    (await replaceBundle({ bundle: { docId: 'd1', quiz: 'bad' } }, { docs: docs.api, questions: questions.api })).success,
    false
  )
})

test('replaceBundle：含未生成占位题的 Bundle 被拒（导出闸门，不落库）', async () => {
  const docs = makeCollection()
  const questions = makeCollection()
  // 跳过②生成：解析产物里 quiz 全是 method=placeholder 的占位题（正确项可为 **、固定 A）
  const raw = makeBundle('## 1. 题一？\n答：一。\n## 2. 题二？\n答：二。', 'd1', false)
  assert.ok(raw.quiz.length > 0 && raw.quiz.every((q) => q.generation.method === 'placeholder'))
  const res = await replaceBundle({ bundle: raw }, { docs: docs.api, questions: questions.api })
  assert.strictEqual(res.success, false)
  assert.strictEqual(questions.records.length, 0)
  assert.strictEqual(docs.records.length, 0)
})
