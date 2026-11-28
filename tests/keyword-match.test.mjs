// 方向关键词匹配的契约测试：仅用于确定性解析器的方向判定。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { checkFileDirection, keywordMatches, normalizeKeywordText, resolveDirection } from '../scripts/keyword-match.mjs'

const root = path.resolve(import.meta.dirname, '..')
const sources = JSON.parse(fs.readFileSync(path.join(root, 'scripts/sources.json'), 'utf8'))
const frontend = sources.directions.find((item) => item.id === 'frontend')
const backend = sources.directions.find((item) => item.id === 'backend')

test('关键词规范化支持全角、空白与 Markdown 标记', () => {
  assert.equal(normalizeKeywordText(' ＶＵＥ　Ｒｏｕｔｅｒ '), 'vue router')
  assert.equal(keywordMatches('Vue Router 的路由模式？', 'vue router'), true)
  assert.equal(keywordMatches('**Vue** 的生命周期？', 'vue'), true)
})

test('ASCII 短关键词按 token 匹配，避免子串假阳性', () => {
  assert.equal(keywordMatches('chain of tools', 'ai'), false)
  assert.equal(keywordMatches('maintain the cache', 'ai'), false)
  assert.equal(keywordMatches('AI Agent 编排', 'ai'), true)
  assert.equal(keywordMatches('review the code', 'vue'), false)
})

test('章节方向评分：Vue 归前端，强证据才改写，弱证据沿用文件方向', () => {
  assert.equal(resolveDirection('Vue 的生命周期与通讯', frontend, sources.directions).id, 'frontend')
  assert.equal(resolveDirection('AI 智能体与 RAG 实践', backend, sources.directions).id, 'ai')
  const weak = resolveDirection('Java 入门', frontend, sources.directions)
  assert.equal(weak.id, 'frontend')
  assert.equal(weak.reason, 'weak-evidence')
})

test('文件级关键词为空时回退方向关键词，仅竞争证据触发人工确认', () => {
  const vueFile = checkFileDirection('1.前端.md Vue 的生命周期 Vue Router', { matchKeywords: [] }, frontend, sources.directions)
  assert.equal(vueFile.ok, true)
  assert.ok(vueFile.matched.length > 0)

  const mismatch = checkFileDirection('秒杀 系统设计 分布式', { matchKeywords: [] }, frontend, sources.directions)
  assert.equal(mismatch.ok, false)
  assert.ok(mismatch.competing.some((item) => item.id === 'scenario'))
})
