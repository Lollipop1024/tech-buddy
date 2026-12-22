// 搜索相关性排序契约：命中集合不变，但最相关的排最前。
//
// 复现的真实问题：搜 `jdk` 时，标题就是「JDK 8 引入了哪些改变游戏规则的新特性？」的条目，
// 和答案摘要里顺带提到「JDK 8+」的 HashMap 混在一起按目录顺序展示，看起来像无关结果。
// 方案 A：标题 > 标签 > 章节 > 摘要 加权排序，只改顺序不改匹配集合。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { rankByRelevance, RELEVANCE_WEIGHT, searchRelevanceScore } from '../src/utils/search-relevance.ts'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

/** 构造最小条目：只保留评分所需字段 */
function entry(id, title, summary = '', sectionTitle = '', tags = []) {
  return { id, title, summary, sectionTitle, tags }
}

test('字段权重满足 标题 > 标签 > 章节 > 摘要，且标题 > 其它字段之和', () => {
  const { title, tag, sectionTitle, summary } = RELEVANCE_WEIGHT
  assert.ok(title > tag && tag > sectionTitle && sectionTitle > summary, '权重顺序错误')
  assert.ok(title > tag + sectionTitle + summary, '标题命中必须压过所有非标题命中之和')
})

test('各字段命中的评分符合预期', () => {
  assert.equal(searchRelevanceScore(entry('1', 'JDK 8 新特性'), 'jdk'), RELEVANCE_WEIGHT.title)
  assert.equal(searchRelevanceScore(entry('1', '其它', '', '', ['JDK版本演进']), 'jdk'), RELEVANCE_WEIGHT.tag)
  assert.equal(searchRelevanceScore(entry('1', '其它', '', 'JDK版本演进'), 'jdk'), RELEVANCE_WEIGHT.sectionTitle)
  assert.equal(searchRelevanceScore(entry('1', '其它', '数组+红黑树（JDK 8+）'), 'jdk'), RELEVANCE_WEIGHT.summary)
  assert.equal(searchRelevanceScore(entry('1', '其它'), 'jdk'), 0)
  assert.equal(searchRelevanceScore(entry('1', 'JDK 8'), ''), 0, '空关键词不评分')
})

test('真实场景：搜 jdk 时标题命中的 JDK 条目排在仅摘要命中的 HashMap 之前', () => {
  // 按目录原始顺序排列（HashMap 在前）—— 复现截图里的顺序
  const entries = [
    entry('hashmap', 'HashMap的底层原理？', '数据结构：数组 + 链表 + 红黑树（JDK 8+）'),
    entry('concurrenthashmap', 'ConcurrentHashMap的实现原理？', 'JDK 7：Segment 分段锁'),
    entry('jdk8', 'JDK 8 引入了哪些改变游戏规则的新特性？', '', 'JDK版本演进与新特性', ['JDK版本演进与新特性']),
    entry('jdk11', 'JDK 11 的关键新特性有哪些？', '', 'JDK版本演进与新特性', ['JDK版本演进与新特性'])
  ]
  const ranked = rankByRelevance(entries, 'jdk')
  const ids = ranked.map((e) => e.id)
  assert.equal(ids[0], 'jdk8', '标题命中的 JDK 8 应排第一')
  assert.equal(ids[1], 'jdk11', '标题命中的 JDK 11 应排第二')
  assert.ok(ids.indexOf('hashmap') > ids.indexOf('jdk8'), '仅摘要命中的 HashMap 应排在标题命中之后')
  assert.ok(ids.indexOf('concurrenthashmap') > ids.indexOf('jdk11'), '仅摘要命中的条目应沉底')
})

test('排序不改匹配集合：所有条目仍在结果里，只是顺序不同', () => {
  const entries = [
    entry('a', '其它', '提到 JDK 8'),
    entry('b', 'JDK 17 新特性'),
    entry('c', '其它', '也提到 JDK')
  ]
  const ranked = rankByRelevance(entries, 'jdk')
  assert.equal(ranked.length, entries.length, '条目数不变')
  assert.deepEqual(
    [...ranked].map((e) => e.id).sort(),
    ['a', 'b', 'c'],
    '结果集合不变，只是顺序改变'
  )
})

test('同分保持稳定顺序；空关键词原样返回且不修改入参', () => {
  const entries = [
    entry('a', 'HashMap', 'JDK 8'),
    entry('b', 'ConcurrentHashMap', 'JDK 7'),
    entry('c', 'JDK 8 新特性')
  ]
  const ranked = rankByRelevance(entries, 'jdk')
  assert.equal(ranked[0].id, 'c')
  assert.equal(ranked[1].id, 'a', '同分（仅摘要命中）应保持原顺序 a 在 b 前')
  assert.equal(ranked[2].id, 'b')

  const emptyKey = rankByRelevance(entries, '')
  assert.deepEqual(emptyKey, entries, '空关键词原样返回')
  assert.equal(emptyKey, entries, '空关键词应返回同一引用')
  assert.deepEqual(entries.map((e) => e.id), ['a', 'b', 'c'], '入参未被修改')
})

test('searchEntries 接入相关性排序且保留原匹配逻辑', () => {
  const service = read('src/services/knowledge.ts')
  assert.ok(service.includes("import { rankByRelevance } from '@/utils/search-relevance'"), '未引入排序函数')
  const fn = service.match(/export function searchEntries[\s\S]*?\n\}/)?.[0] ?? ''
  assert.ok(fn.includes('rankByRelevance('), 'searchEntries 未调用相关性排序')
  assert.ok(fn.includes('haystack.includes(key)'), '原匹配逻辑被改动（匹配集合必须不变）')
  assert.ok(fn.includes('if (!key) return true'), '空关键词匹配逻辑缺失')
})
