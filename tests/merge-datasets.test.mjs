'use strict'
/**
 * 数据集合并工具的契约测试：保证合并结果可被端上 normalizeCatalog 与云函数 validateCatalog 接受。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const require = createRequire(import.meta.url)
const { validateCatalog } = require('../cloudfunctions/admin/actions/catalog.js')

/** 构造一个最小合法数据集包 */
function makePackage(entries, categories, sections, directions) {
  return {
    version: '1.0.0',
    manifest: { entries: entries.length },
    catalog: {
      meta: { title: 'Tech Buddy 面试知识库', description: '测试', updatedAt: '2026-11-27', schemaVersion: '1.0.0' },
      categories,
      entries,
      directions,
      sections
    }
  }
}

test('多包合并后条目去重、分类与章节序号重排且通过云端校验', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-merge-'))
  try {
    const directions = [
      { id: 'frontend', name: '前端', order: 1, summary: '' },
      { id: 'backend', name: '后端', order: 2, summary: '' },
      { id: 'ai', name: 'AI', order: 3, summary: '' },
      { id: 'scenario', name: '场景', order: 4, summary: '' }
    ]
    const entryA = {
      id: 'aaa1',
      categoryId: 'sec-a',
      title: 'A 标题',
      summary: '答案：自动摘要',
      answer: '**答案：** 正文',
      tags: [],
      order: 1,
      minutes: 3,
      updatedAt: '2026-11-27',
      directionId: 'backend',
      sectionId: 'sec-a',
      hasOutline: true
    }
    const entryB = {
      id: 'bbb2',
      categoryId: 'sec-b',
      title: 'B 标题',
      summary: '答案：自动摘要',
      answer: '**答案：** 正文 B',
      tags: [],
      order: 1,
      minutes: 3,
      updatedAt: '2026-11-27',
      directionId: 'ai',
      sectionId: 'sec-b'
    }
    // 第一个包含 A、B 两个分类；第二个包含 B 分类（序号重复）+ C 分类，条目与第一个包部分重叠。
    fs.writeFileSync(
      path.join(dir, 'pack-1.json'),
      JSON.stringify(
        makePackage(
          [entryA],
          [
            { id: 'sec-a', name: '章节 A', summary: '', order: 1, icon: '' },
            { id: 'sec-b', name: '章节 B', summary: '', order: 2, icon: '' }
          ],
          [
            { id: 'sec-a', directionId: 'backend', title: '章节 A', order: 1 },
            { id: 'sec-b', directionId: 'ai', title: '章节 B', order: 2 }
          ],
          directions
        )
      )
    )
    fs.writeFileSync(
      path.join(dir, 'pack-2.json'),
      JSON.stringify(
        makePackage(
          [{ ...entryB, summary: '答案：另一份自动摘要', order: 2 }],
          [
            { id: 'sec-b', name: '章节 B', summary: '', order: 1, icon: '' },
            { id: 'sec-c', name: '章节 C', summary: '', order: 2, icon: '' }
          ],
          [
            { id: 'sec-b', directionId: 'ai', title: '章节 B', order: 1 },
            { id: 'sec-c', directionId: 'scenario', title: '章节 C', order: 2 }
          ],
          directions
        )
      )
    )

    const output = path.join(dir, 'merged.json')
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'merge-datasets.mjs'), output, dir], {
      cwd: ROOT
    })

    const merged = JSON.parse(fs.readFileSync(output, 'utf8'))
    // 云端校验为抛错式：通过即不抛错，抛错即代表契约不满足。
    assert.doesNotThrow(() => validateCatalog(merged), '合并结果未通过云端校验')
    // 云端校验后的归一化结果应与合并输出一致（字段不丢失）。
    const validated = validateCatalog(merged)
    assert.equal(validated.entries.length, merged.entries.length)
    assert.equal(validated.categories.length, merged.categories.length)
    assert.equal(merged.entries.length, 2, '重复条目未去重')
    assert.equal(merged.categories.length, 3, '分类未正确合并')
    assert.equal(merged.sections.length, 3, '章节未正确合并')
    // 分类 order 在所属方向内唯一（跨方向可重复），合并后必须重排为方向内连续序号。
    const ordersByDirection = new Map()
    for (const category of merged.categories) {
      const section = merged.sections.find((item) => item.id === category.id)
      const directionId = section ? section.directionId : 'unknown'
      const list = ordersByDirection.get(directionId) ?? []
      list.push(category.order)
      ordersByDirection.set(directionId, list)
    }
    for (const [directionId, list] of ordersByDirection) {
      assert.equal(new Set(list).size, list.length, `方向 ${directionId} 内分类 order 存在重复`)
    }
    // 裁剪字段：自动摘要等端上不消费的字段被移除。
    assert.ok(!('summary' in merged.entries[0]), '自动摘要未被裁剪')
    assert.ok(!('hasOutline' in merged.entries[0]), '历史废弃字段未被裁剪')
    // 四方向齐全且统计已回填。
    assert.deepEqual(merged.directions.map((item) => item.id), ['frontend', 'backend', 'ai', 'scenario'])
    assert.equal(merged.directions.find((item) => item.id === 'backend').entryCount, 1)
    assert.equal(merged.directions.find((item) => item.id === 'ai').entryCount, 1)
    // 条目摘要被裁掉后，端上展示摘要走 displaySummary 兜底，不会白屏。
    assert.ok(merged.entries.every((item) => item.answer.length > 0), '存在正文为空的条目')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('合并工具裁剪的口径与文档一致，且不引入题型概念', () => {
  const script = fs.readFileSync(path.join(ROOT, 'scripts', 'merge-datasets.mjs'), 'utf8')
  assert.ok(script.includes("DROPPABLE_ENTRY_FIELDS = ['summary', 'referenceCategoryId', 'timeBudget', 'hasOutline']"))
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'data-model.md'), 'utf8')
  assert.ok(doc.includes('`ref:` 对齐标签'))
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  assert.ok(pkg.scripts['dataset:merge'], 'package.json 未登记 dataset:merge 脚本')
})

test('增量模式只替换指定方向，其余方向沿用底包', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-merge-inc-'))
  try {
    const directions = [
      { id: 'frontend', name: '前端', order: 1, summary: '' },
      { id: 'backend', name: '后端', order: 2, summary: '' },
      { id: 'ai', name: 'AI', order: 3, summary: '' },
      { id: 'scenario', name: '场景', order: 4, summary: '' }
    ]
    const makeEntry = (id, categoryId, title, directionId) => ({
      id,
      categoryId,
      title,
      summary: '答案：自动摘要',
      answer: `**答案：** ${title}`,
      tags: [],
      order: 1,
      minutes: 3,
      updatedAt: '2026-11-27',
      directionId,
      sectionId: categoryId
    })

    // 底包：后端 + AI 各一条。
    const base = makePackage(
      [makeEntry('old-backend', 'sec-backend', '后端旧版', 'backend'), makeEntry('old-ai', 'sec-ai', 'AI 旧版', 'ai')],
      [
        { id: 'sec-backend', name: '后端章节', summary: '', order: 1, icon: '' },
        { id: 'sec-ai', name: 'AI 章节', summary: '', order: 1, icon: '' }
      ],
      [
        { id: 'sec-backend', directionId: 'backend', title: '后端章节', order: 1 },
        { id: 'sec-ai', directionId: 'ai', title: 'AI 章节', order: 1 }
      ],
      directions
    )
    const baseFile = path.join(dir, 'base.json')
    fs.writeFileSync(baseFile, JSON.stringify(base))

    // 新包：只有 AI 方向，且是新版内容。
    const newPack = makePackage(
      [makeEntry('new-ai', 'sec-ai-new', 'AI 新版', 'ai')],
      [{ id: 'sec-ai-new', name: 'AI 新章节', summary: '', order: 1, icon: '' }],
      [{ id: 'sec-ai-new', directionId: 'ai', title: 'AI 新章节', order: 1 }],
      directions
    )
    const packDir = path.join(dir, 'packs')
    fs.mkdirSync(packDir)
    fs.writeFileSync(path.join(packDir, 'ai.json'), JSON.stringify(newPack))

    const output = path.join(dir, 'incremental.json')
    execFileSync(
      process.execPath,
      [path.join(ROOT, 'scripts', 'merge-datasets.mjs'), '--base', baseFile, output, packDir],
      { cwd: ROOT, env: { ...process.env, MERGE_DIRECTIONS: 'ai' } }
    )

    const incremental = JSON.parse(fs.readFileSync(output, 'utf8'))
    assert.doesNotThrow(() => validateCatalog(incremental), '增量结果未通过云端校验')
    const titles = incremental.entries.map((item) => item.title).sort()
    assert.deepEqual(titles, ['AI 新版', '后端旧版'], '增量结果的方向替换不正确')
    // 后端方向的分类与章节必须保留，AI 方向的新分类替换旧分类。
    const categoryIds = incremental.categories.map((item) => item.id).sort()
    assert.deepEqual(categoryIds, ['sec-ai-new', 'sec-backend'], '分类替换不正确')
    assert.equal(incremental.sections.length, 2, '章节替换不正确')
    // 条目不得引用已移除的分类。
    const known = new Set(categoryIds)
    assert.ok(incremental.entries.every((item) => known.has(item.categoryId)), '存在悬空分类引用')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('同一 ID 在多个包中出现时以构建时间较新者为准', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-merge-newer-'))
  try {
    const directions = [{ id: 'backend', name: '后端', order: 1, summary: '' }]
    const buildEntry = (answer) => ({
      id: 'same-id',
      categoryId: 'sec-1',
      title: '同一标题',
      summary: '答案：自动摘要',
      answer,
      tags: [],
      order: 1,
      minutes: 3,
      updatedAt: '2026-11-27',
      directionId: 'backend',
      sectionId: 'sec-1'
    })
    const makeDir = (name, answer, generatedAt) => {
      const sub = path.join(dir, name)
      fs.mkdirSync(sub)
      const pack = makePackage(
        [buildEntry(answer)],
        [{ id: 'sec-1', name: '章节', summary: '', order: 1, icon: '' }],
        [{ id: 'sec-1', directionId: 'backend', title: '章节', order: 1 }],
        directions
      )
      pack.manifest = { ...pack.manifest, generatedAt }
      fs.writeFileSync(path.join(sub, 'pack.json'), JSON.stringify(pack))
      return sub
    }
    const older = makeDir('older', '**答案：** 旧内容', '2026-11-20T00:00:00.000Z')
    const newer = makeDir('newer', '**答案：** 新内容', '2026-11-27T00:00:00.000Z')

    const output = path.join(dir, 'merged.json')
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'merge-datasets.mjs'), output, older, newer], {
      cwd: ROOT
    })
    const merged = JSON.parse(fs.readFileSync(output, 'utf8'))
    assert.equal(merged.entries.length, 1, '重复条目未去重')
    assert.equal(merged.entries[0].answer, '**答案：** 新内容', '未采用构建时间较新的内容')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
