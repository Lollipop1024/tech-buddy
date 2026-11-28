// 知识目录契约测试：种子 JSON 必须与 docs/data-model.md 的新模型一致。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'src/mock/knowledge-catalog.json'), 'utf8'))
const FORBIDDEN_FIELDS = ['kind', 'type', 'options', 'answerKeys', 'score', 'correct', 'quizId', 'sessionId']

test('目录元信息符合 1.0.0 契约', () => {
  assert.equal(catalog.meta.schemaVersion, '1.0.0')
  assert.ok(catalog.meta.title.length > 0)
  assert.ok(catalog.meta.description.length > 0)
  assert.match(catalog.meta.updatedAt, /^\d{4}-\d{2}-\d{2}$/)
})

test('专题分类 ID 全局唯一，order 在所属方向内唯一', () => {
  assert.ok(catalog.categories.length >= 25, '专题数量不足')
  // v2 数据集中 categories 即 sections，order 是按方向从源文档解析出的章节序号，
  // 因此只在 directionId 范围内唯一，不能要求全局唯一。
  const sectionDirections = new Map((catalog.sections ?? []).map((item) => [item.id, item.directionId]))
  const ids = new Set()
  const orders = new Set()
  for (const category of catalog.categories) {
    assert.match(category.id, /^[a-z0-9-]+$/)
    assert.ok(!ids.has(category.id), `分类 ID 重复：${category.id}`)
    const scope = sectionDirections.get(category.id) ?? 'legacy'
    const key = `${scope}:${category.order}`
    assert.ok(!orders.has(key), `方向内分类顺序重复：${key}`)
    ids.add(category.id)
    orders.add(key)
    assert.ok(category.name.length > 0)
  }
})

test('目录包含四方向与章节，条目可回溯到方向/章节', () => {
  assert.deepEqual((catalog.directions ?? []).map((item) => item.id), ['frontend', 'backend', 'ai', 'scenario'])
  assert.ok((catalog.sections?.length ?? 0) >= 25, '章节数量不足')
  const sectionIds = new Set((catalog.sections ?? []).map((item) => item.id))
  for (const entry of catalog.entries) {
    assert.ok(entry.directionId, `条目缺少 directionId：${entry.id}`)
    assert.ok(sectionIds.has(entry.sectionId), `条目章节引用无效：${entry.id}`)
    assert.ok(entry.sectionTitle, `条目缺少 sectionTitle：${entry.id}`)
    assert.ok(entry.sourceHash, `条目缺少 sourceHash：${entry.id}`)
  }
})

test('知识点条目字段、分类引用与序号约束', () => {
  assert.ok(catalog.entries.length >= 50, '知识点数量不足')
  const ids = new Set()
  const categoryIds = new Set(catalog.categories.map((item) => item.id))
  const orders = new Map()
  for (const entry of catalog.entries) {
    assert.ok(!ids.has(entry.id), `条目 ID 重复：${entry.id}`)
    ids.add(entry.id)
    assert.ok(categoryIds.has(entry.categoryId), `条目引用未知分类：${entry.id}`)
    assert.ok(entry.title.length > 0 && entry.answer.length > 0)
    assert.ok(Number.isInteger(entry.order) && entry.order >= 1)
    assert.ok(Number.isInteger(entry.minutes) && entry.minutes >= 1)
    assert.match(entry.updatedAt, /^\d{4}-\d{2}-\d{2}$/)
    const key = `${entry.categoryId}:${entry.order}`
    assert.ok(!orders.has(key), `分类内序号重复：${key}`)
    orders.set(key, true)
    for (const field of FORBIDDEN_FIELDS) {
      assert.ok(!(field in entry), `条目 ${entry.id} 含出题字段 ${field}`)
    }
    assert.equal(new Set(entry.tags).size, entry.tags.length, `条目 ${entry.id} 标签重复`)
  }
})

test('答案正文使用受限 Markdown 子集，不含真实 HTML 标签', () => {
  // 代码围栏内的 <T>、<br/> 等属于原文代码，AnswerContent 按纯文本渲染，不属于 HTML 注入。
  const htmlTagNames = 'a|abbr|b|blockquote|br|code|div|em|h1|h2|h3|h4|h5|h6|hr|i|img|li|ol|p|pre|script|section|small|span|strong|style|sub|sup|table|tbody|td|th|thead|tr|u|ul|video|iframe'
  const htmlPattern = new RegExp(`</?(?:${htmlTagNames})(\\s[^>]*)?/?>`, 'gi')
  for (const entry of catalog.entries) {
    const prose = entry.answer.replace(/^[ \t]*(`{3,}|~{3,})[\s\S]*?^[ \t]*\1[ \t]*$/gm, '')
    assert.ok(!htmlPattern.test(prose), `条目 ${entry.id} 正文含 HTML 标签`)
    htmlPattern.lastIndex = 0
    const fences = entry.answer.match(/^```/gm) ?? []
    assert.equal(fences.length % 2, 0, `条目 ${entry.id} 代码围栏未闭合`)
  }
})
