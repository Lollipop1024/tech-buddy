import assert from 'node:assert'
import test from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const parser = require('../scripts/parser-core.cjs')
const { handleParse } = require('../cloudfunctions/admin/parse-handler.cjs')

const NOW = () => 1700000000000

/** 云数据库集合的最小可测替身：支持 where/skip/limit/get、add、doc().update() */
function makeCollection(initial = []) {
  const records = initial.map((r) => ({ ...r }))
  const state = { added: [], updated: [], failAddOnce: false }
  let filter = {}
  let skipN = 0
  let limitN = 100

  const api = {
    where(cond = {}) {
      filter = cond
      skipN = 0
      limitN = 100
      return api
    },
    skip(n) { skipN = n; return api },
    limit(n) { limitN = n; return api },
    async get() {
      const matched = records.filter((r) =>
        Object.entries(filter).every(([k, v]) => r[k] === v)
      )
      return { data: matched.slice(skipN, skipN + limitN).map((r) => ({ ...r })) }
    },
    async add({ data }) {
      if (state.failAddOnce) {
        state.failAddOnce = false
        throw new Error('mock add failed')
      }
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
        }
      }
    }
  }
  return { api, state, records }
}

const makeDocs = () =>
  makeCollection([{
    _id: 'doc1',
    docId: 'd1',
    fileName: 'A-d1.md',
    fileID: 'cloud://raw/d1.md',
    status: 'uploaded',
    questionCount: 0
  }])

const TWO_QUESTIONS = ['## 1. 题一？', '答：一。', '## 2. 题二？', '答：二。'].join('\n')

const downloadOk = (markdown) => async () => ({
  fileContent: Buffer.from(markdown, 'utf8')
})

const baseArgs = (overrides = {}) => ({
  docId: 'd1',
  docs: makeDocs().api,
  questions: makeCollection().api,
  downloadFile: downloadOk(TWO_QUESTIONS),
  parser,
  now: NOW,
  ...overrides
})

// ——— 正常链路 ———

test('parse：下载→解析→批量新增→回写 parsed 状态与报告', async () => {
  const docs = makeDocs()
  const questions = makeCollection()
  const res = await handleParse(baseArgs({ docs: docs.api, questions: questions.api }))

  assert.strictEqual(res.success, true)
  assert.strictEqual(res.data.qaCount, 2)
  assert.deepStrictEqual(res.data.upsert, { added: 2, updated: 0, kept: 0, failed: 0 })
  assert.strictEqual(questions.state.added.length, 2)
  assert.strictEqual(questions.state.added[0].status, 'draft')
  assert.strictEqual(questions.state.added[0].answer, '一。')
  assert.strictEqual(docs.records[0].status, 'parsed')
  assert.strictEqual(docs.records[0].questionCount, 2)
  assert.strictEqual(docs.records[0].lastReport.docId, 'd1')
  assert.strictEqual(docs.records[0].updatedAt, NOW())
})

test('parse：相同文档二次解析走 update，不产生重复题，被覆盖项回 draft', async () => {
  const docs = makeDocs()
  const first = makeCollection()
  await handleParse(baseArgs({ docs: docs.api, questions: first.api }))

  const second = makeCollection(first.state.added.map((r) => ({ ...r })))
  const res = await handleParse(baseArgs({ docs: docs.api, questions: second.api }))

  assert.strictEqual(res.success, true)
  assert.strictEqual(res.data.upsert.added, 0)
  assert.strictEqual(res.data.upsert.updated, 2)
  assert.strictEqual(second.state.added.length, 0)
  assert.strictEqual(second.records.length, 2)
  assert.ok(second.state.updated.every((u) => u.data.status === 'draft'))
})

test('parse：既有但本次未出现的题目保留，questionCount 计入保留项', async () => {
  const docs = makeDocs()
  const questions = makeCollection([{
    _id: 'legacy', id: 'legacy-id', docId: 'd1', title: '旧题', status: 'published'
  }])
  const res = await handleParse(baseArgs({ docs: docs.api, questions: questions.api }))

  assert.strictEqual(res.data.upsert.kept, 1)
  assert.strictEqual(res.data.questionCount, 3)
  assert.strictEqual(questions.records.find((r) => r._id === 'legacy').status, 'published')
  assert.strictEqual(docs.records[0].questionCount, 3)
})

// ——— 错误处理与边界 ———

test('错误：非法 docId 在校验阶段拒绝，且不触发下载', async () => {
  let downloads = 0
  for (const bad of ['', '../evil', 'a/b', '空格 doc', null, 123, 'x'.repeat(65)]) {
    const res = await handleParse(baseArgs({
      docId: bad,
      downloadFile: async () => { downloads++; return { fileContent: Buffer.from('') } }
    }))
    assert.strictEqual(res.success, false)
    assert.strictEqual(res.stage, 'validate')
  }
  assert.strictEqual(downloads, 0)
})

test('错误：文档不存在 / fileID 缺失均在 lookup 阶段拒绝', async () => {
  const missing = await handleParse(baseArgs({ docs: makeCollection().api }))
  assert.strictEqual(missing.stage, 'lookup')

  const noFile = makeCollection([{ _id: 'doc1', docId: 'd1', fileName: 'A-d1.md' }])
  const res = await handleParse(baseArgs({ docs: noFile.api }))
  assert.strictEqual(res.stage, 'lookup')
  assert.strictEqual(res.message, 'fileID missing')
})

test('错误：下载失败回写 lastError，不抛异常', async () => {
  const docs = makeDocs()
  const res = await handleParse(baseArgs({
    docs: docs.api,
    downloadFile: async () => { throw new Error('network down') }
  }))
  assert.strictEqual(res.success, false)
  assert.strictEqual(res.stage, 'download')
  assert.strictEqual(docs.records[0].lastError, 'download failed')
})

test('错误：超过字节上限在 size 阶段拒绝', async () => {
  const res = await handleParse(baseArgs({
    downloadFile: downloadOk('x'.repeat(parser.MAX_BYTES + 1))
  }))
  assert.strictEqual(res.success, false)
  assert.strictEqual(res.stage, 'size')
})

test('错误：空文档在 parse 阶段拒绝，文档状态回退 uploaded', async () => {
  const docs = makeDocs()
  const res = await handleParse(baseArgs({
    docs: docs.api,
    downloadFile: downloadOk('')
  }))
  assert.strictEqual(res.success, false)
  assert.strictEqual(res.stage, 'parse')
  assert.strictEqual(docs.records[0].status, 'uploaded')
  assert.strictEqual(docs.records[0].questionCount, 0)
  assert.ok(docs.records[0].lastReport.warnings.length > 0)
})

test('容错：单条写入失败不中断整批，报告记录 failed 数', async () => {
  const docs = makeDocs()
  const questions = makeCollection()
  questions.state.failAddOnce = true
  const res = await handleParse(baseArgs({ docs: docs.api, questions: questions.api }))

  assert.strictEqual(res.success, true)
  assert.strictEqual(res.data.upsert.failed, 1)
  assert.strictEqual(questions.state.added.length, 1)
  assert.ok(res.data.warnings.some((w) => w.includes('写入失败')))
})

test('边界：既有题超过 100 条时分页取全，避免漏判导致重复插入', async () => {
  const docs = makeDocs()
  const parsed = parser.parseDocument(TWO_QUESTIONS, { fileName: 'A-d1.md', docId: 'd1' }).questions
  const existing = [
    ...parsed.map((q, i) => ({ ...q, _id: `r${i}`, status: 'published' })),
    ...Array.from({ length: 118 }, (_, i) => ({
      _id: `f${i}`, id: `filler-${i}`, docId: 'd1', title: `旧题${i}`, status: 'published'
    }))
  ]
  const questions = makeCollection(existing)
  const res = await handleParse(baseArgs({ docs: docs.api, questions: questions.api }))

  assert.strictEqual(res.success, true)
  assert.strictEqual(res.data.upsert.kept, 118)
  assert.strictEqual(res.data.upsert.updated, 2)
  assert.strictEqual(res.data.upsert.added, 0)
  assert.strictEqual(res.data.questionCount, 120)
})

test('契约：非法题目在入库前被淘汰并计入 warnings，不写入脏数据', async () => {
  const docs = makeDocs()
  const questions = makeCollection()
  const good = parser.parseDocument('## 1. 正常题？\n答：好。\n', {
    fileName: 'A-contract.md',
    docId: 'd1'
  }).questions[0]
  const bad = { ...good, id: 'bad-1', kind: 'unknown', status: 'pending' }
  const badParser = {
    MAX_BYTES: parser.MAX_BYTES,
    parseDocument: () => ({
      questions: [bad, good],
      report: { skipped: false, qaCount: 2, warnings: [] }
    }),
    planUpsert: parser.planUpsert,
    validateQuestionItem: parser.validateQuestionItem
  }

  const res = await handleParse(baseArgs({
    docs: docs.api,
    questions: questions.api,
    parser: badParser
  }))

  assert.strictEqual(res.success, true)
  assert.strictEqual(res.data.contract.invalid, 1)
  assert.strictEqual(res.data.contract.valid, 1)
  assert.strictEqual(questions.state.added.length, 1)
  assert.ok(res.data.warnings.some((w) => w.includes('契约校验淘汰')))
})
