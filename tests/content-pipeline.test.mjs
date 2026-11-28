// 内容管线测试：四方向配置、解析产物与数据集构建的契约。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'))
const exists = (rel) => fs.existsSync(path.join(root, rel))

test('sources.json 使用四方向主分类', () => {
  const sources = readJson('scripts/sources.json')
  assert.equal(sources.version, '2.0.0')
  assert.deepEqual(sources.directions.map((item) => item.id), ['frontend', 'backend', 'ai', 'scenario'])
  assert.ok(sources.directions.every((item) => item.name && item.order >= 1))
  assert.ok(sources.files.every((item) => item.directionId && item.profile && item.role))
  assert.ok(sources.files.some((item) => item.role === 'canonical' && item.directionId === 'backend'))
  assert.ok(sources.files.some((item) => item.directionId === 'ai' && item.profile === 'mock'))
})

test('方向关键词与技术领域准确对应', () => {
  const sources = readJson('scripts/sources.json')
  const frontend = sources.directions.find((item) => item.id === 'frontend')
  const scenario = sources.directions.find((item) => item.id === 'scenario')
  assert.ok(frontend.matchKeywords.includes('vue'))
  assert.ok(frontend.matchKeywords.includes('vue router'))
  assert.ok(!scenario.matchKeywords.includes('面试常见'), '泛化关键词会误伤其他方向')
})

test('参考站分类已降级为可选映射', () => {
  const map = readJson('scripts/reference-category-map.json')
  assert.ok(Array.isArray(map) && map.length > 0)
  assert.ok(map.every((item) => typeof item.id === 'string' && Array.isArray(item.keywords)))
  assert.ok(!fs.existsSync(path.join(root, 'scripts/category-map.json')))
})

const parsedPath = 'scripts/_gen/parsed-entries.json'
test('解析产物携带方向与章节字段', { skip: !exists(parsedPath) }, () => {
  const parsed = readJson(parsedPath)
  assert.equal(parsed.version, '2.0.0')
  assert.equal(parsed.directions.length, 4)
  assert.ok(parsed.sections.length > 0)
  assert.ok(parsed.entries.length > 0)
  assert.ok(parsed.entries.every((entry) => ['frontend', 'backend', 'ai', 'scenario'].includes(entry.directionId)))
  assert.ok(parsed.entries.every((entry) => entry.sectionId && entry.sectionTitle))
  assert.ok(parsed.entries.every((entry) => entry.sourceHash && entry.chunks?.length > 0))
  const keys = parsed.entries.map((entry) => `${entry.directionId}|${entry.title.trim().toLowerCase()}`)
  assert.equal(new Set(keys).size, keys.length)
})

const catalogPath = 'scripts/_gen/catalog-index.json'
test('数据集目录兼容旧版 categoryId 校验', { skip: !exists(catalogPath) }, () => {
  const catalog = readJson(catalogPath)
  const categoryIds = new Set(catalog.categories.map((category) => category.id))
  const orders = new Map()
  for (const entry of catalog.entries) {
    assert.ok(categoryIds.has(entry.categoryId), `未知分类 ${entry.categoryId}`)
    const key = `${entry.categoryId}:${entry.order}`
    assert.ok(!orders.has(key), `分类内序号重复 ${key}`)
    orders.set(key, true)
    assert.ok(entry.directionId && entry.sectionId)
  }
  assert.ok(catalog.directions?.length === 4)
  assert.ok(catalog.sections?.length > 0)
})

test('题目正文按自身边界切分并保留代码/表格/图片', () => {
  const genDir = path.join(root, 'scripts', '_gen')
  const names = ['parsed-entries.json', 'parse-report.json']
  const backups = new Map()
  for (const name of names) {
    const file = path.join(genDir, name)
    if (fs.existsSync(file)) backups.set(file, fs.readFileSync(file))
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-entry-parse-'))
  const source = [
    '# 第一部分：Vue前端（10-15分钟）',
    '',
    '## 1. Vue 的生命周期？',
    '答案一',
    '```javascript',
    'const a = 1',
    '```',
    '| 阶段 | 钩子 |',
    '| --- | --- |',
    '| 创建 | created |',
    '![流程图](./flow.png)',
    '',
    '## 2. Vue Router 模式？',
    '答案二',
    '~~~nginx',
    'location / {}',
    '~~~'
  ].join('\n')
  fs.writeFileSync(path.join(dir, 'case.md'), source)
  const sources = readJson('scripts/sources.json')
  sources.sourceDir = dir
  sources.files = [{
    file: 'case.md',
    role: 'canonical',
    directionId: 'frontend',
    profile: 'part',
    matchKeywords: ['前端', 'vue'],
    enabled: true
  }]
  const sourcesFile = path.join(dir, 'sources.json')
  fs.writeFileSync(sourcesFile, JSON.stringify(sources))

  const result = spawnSync(process.execPath, ['scripts/parse-interview-md.mjs'], {
    cwd: root,
    env: { ...process.env, SOURCES_FILE: sourcesFile, INTERVIEW_SOURCE_DIR: dir },
    encoding: 'utf8'
  })
  try {
    assert.equal(result.status, 0, result.stderr)
    const parsed = JSON.parse(fs.readFileSync(path.join(genDir, 'parsed-entries.json'), 'utf8'))
    assert.equal(parsed.entries.length, 2)
    const [first, second] = parsed.entries
    assert.ok(!first.answer.includes('答案二'), '第一题不应包含第二题正文')
    assert.ok(!second.answer.includes('答案一'), '第二题不应重复第一题正文')
    assert.ok(!first.answer.includes('# 第一部分'), '正文不应回灌章节标题')
    assert.ok(first.answer.includes('```javascript'))
    assert.ok(first.answer.includes('| 阶段 | 钩子 |'))
    assert.ok(first.answer.includes('![流程图](./flow.png)'))
    assert.ok(second.answer.includes('~~~nginx'))
  } finally {
    for (const name of names) {
      const file = path.join(genDir, name)
      if (backups.has(file)) fs.writeFileSync(file, backups.get(file))
      else fs.rmSync(file, { force: true })
    }
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('多级小数编号完整保留，不与一级编号混淆', () => {
  const genDir = path.join(root, 'scripts', '_gen')
  const names = ['parsed-entries.json', 'parse-report.json']
  const backups = new Map()
  for (const name of names) {
    const file = path.join(genDir, name)
    if (fs.existsSync(file)) backups.set(file, fs.readFileSync(file))
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-numbering-'))
  const source = [
    '# 第一部分：并发编程',
    '',
    '## 23.9 线程池的 execute 和 submit 有什么区别？',
    '答案一',
    '',
    '## 1.2.3 多级编号题？',
    '答案二',
    '',
    '## 4. 普通编号题？',
    '答案三'
  ].join('\n')
  fs.writeFileSync(path.join(dir, 'case.md'), source)
  const sources = readJson('scripts/sources.json')
  sources.sourceDir = dir
  sources.files = [{
    file: 'case.md',
    role: 'canonical',
    directionId: 'frontend',
    profile: 'part',
    matchKeywords: ['前端'],
    enabled: true
  }]
  const sourcesFile = path.join(dir, 'sources.json')
  fs.writeFileSync(sourcesFile, JSON.stringify(sources))

  const result = spawnSync(process.execPath, ['scripts/parse-interview-md.mjs'], {
    cwd: root,
    env: { ...process.env, SOURCES_FILE: sourcesFile, INTERVIEW_SOURCE_DIR: dir },
    encoding: 'utf8'
  })
  try {
    assert.equal(result.status, 0, result.stderr)
    const parsed = JSON.parse(fs.readFileSync(path.join(genDir, 'parsed-entries.json'), 'utf8'))
    assert.deepEqual(parsed.entries.map((item) => item.title), [
      '23.9 线程池的 execute 和 submit 有什么区别？',
      '1.2.3 多级编号题？',
      '普通编号题？'
    ])
    assert.equal(parsed.entries[0].rawTitle, '23.9 线程池的 execute 和 submit 有什么区别？')
  } finally {
    for (const name of names) {
      const file = path.join(genDir, name)
      if (backups.has(file)) fs.writeFileSync(file, backups.get(file))
      else fs.rmSync(file, { force: true })
    }
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('AI profile 的多级编号捕获到 index 且不影响标题', () => {
  const sources = readJson('scripts/sources.json')
  const ai = sources.directions.find((item) => item.id === 'ai')
  const chapter = new RegExp(ai.sectionProfiles.chapter.entryPattern)
  const mock = new RegExp(ai.sectionProfiles.mock.entryPattern)
  assert.equal(chapter.exec('1.2 单 Agent ReAct？').groups.index, '1.2')
  assert.equal(chapter.exec('1.2.3 多级编号？').groups.index, '1.2.3')
  assert.equal(chapter.exec('1.2.3 多级编号？').groups.title, '多级编号？')
  assert.equal(mock.exec('1.2.3 【概念】多级编号？').groups.index, '1.2.3')
  assert.equal(mock.exec('1.2.3 【概念】多级编号？').groups.title, '多级编号？')
})
