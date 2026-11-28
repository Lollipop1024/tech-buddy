'use strict'
/**
 * 本地种子瘦身：把 src/mock/knowledge-catalog.json 压缩为「结构完整的最小样本」。
 *
 * 背景：本地种子是小程序主包的静态依赖，仅在云端目录不可用时作为离线兜底。
 * 完整种子（299 条、含全部图表与代码高亮产物）约 1261KB，会把主包 common.js 撑到 1.6MB，
 * 逼近小程序主包 2MB 上限。正文与产物已随目录按方向发布到云端，种子无需携带全量内容。
 *
 * 瘦身口径：
 * 1. 保留全部章节（sections）与分类（categories），保证四方向与章节层级结构完整；
 * 2. 每个章节只保留 1 条代表性条目（正文最短者），保证列表、详情、导航链路可走通；
 * 3. 剔除 `diagrams` 与 `highlightedBlocks`：这两类构建期产物体积占比最高
 *    （约 66KB + 409KB），且端上缺失时按源码降级展示，不影响可读性；
 * 4. 保留条目的 answer / sourceHash / sectionTitle / directionId / sectionId 等回溯字段。
 *
 * 用法：node scripts/slim-seed.mjs [--write]
 *   默认只报告体积变化；--write 才写回种子文件。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SEED_FILE = path.join(ROOT, 'src', 'mock', 'knowledge-catalog.json')
/** 剔除的构建期产物字段：体积占比最高，端上可按源码降级 */
const DROPPED_ENTRY_FIELDS = ['diagrams', 'highlightedBlocks']

const byteSize = (value) => Buffer.byteLength(JSON.stringify(value))

/** 每个章节保留的条目数：2 条足以让列表页有内容可展示，同时体积可控 */
const ENTRIES_PER_SECTION = 2

/**
 * 选出每个章节的代表条目：正文最短者优先，正文相同则取序号最小者。
 * 选最短是为了让种子体积尽可能小，同时仍能覆盖详情页渲染链路。
 * @param {Array} entries - 全部条目
 * @returns {Array} 每个章节保留的条目
 */
function pickRepresentatives(entries) {
  const grouped = new Map()
  for (const entry of entries) {
    if (!grouped.has(entry.categoryId)) grouped.set(entry.categoryId, [])
    grouped.get(entry.categoryId).push(entry)
  }
  const picked = []
  for (const list of grouped.values()) {
    list.sort((left, right) => {
      const leftLength = (left.answer || '').length
      const rightLength = (right.answer || '').length
      return leftLength - rightLength || left.order - right.order
    })
    picked.push(...list.slice(0, ENTRIES_PER_SECTION))
  }
  return picked
}

/**
 * 构造瘦身后的种子目录。
 * @param {object} seed - 原始种子目录
 * @returns {{ catalog: object, kept: number, dropped: number }} 瘦身结果
 */
function slimCatalog(seed) {
  const entries = Array.isArray(seed.entries) ? seed.entries : []
  const kept = pickRepresentatives(entries).map((entry) => {
    const next = { ...entry }
    for (const field of DROPPED_ENTRY_FIELDS) delete next[field]
    return next
  })
  // 条目序号在章节内必须唯一且连续，否则端上与云端校验都会拒绝。
  const orderByCategory = new Map()
  for (const entry of kept) {
    const used = orderByCategory.get(entry.categoryId) ?? new Set()
    let order = 1
    while (used.has(order)) order += 1
    used.add(order)
    orderByCategory.set(entry.categoryId, used)
    entry.order = order
  }
  return {
    catalog: {
      ...seed,
      entries: kept
    },
    kept: kept.length,
    dropped: entries.length - kept.length
  }
}

function main() {
  const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'))
  const before = byteSize(seed)
  const { catalog, kept, dropped } = slimCatalog(seed)
  const after = byteSize(catalog)

  console.log('种子瘦身预览')
  console.log(`  条目：${seed.entries.length} → ${kept}（每个章节保留 ${ENTRIES_PER_SECTION} 条）`)
  console.log(`  体积：${(before / 1024).toFixed(0)}KB → ${(after / 1024).toFixed(0)}KB（减少 ${((before - after) / 1024).toFixed(0)}KB）`)
  console.log(`  章节：${(seed.sections || []).length} → ${(catalog.sections || []).length}（保留全部）`)
  console.log(`  分类：${(seed.categories || []).length} → ${(catalog.categories || []).length}（保留全部）`)
  console.log(`  剔除字段：${DROPPED_ENTRY_FIELDS.join('、')}`)

  if (!process.argv.includes('--write')) {
    console.log('\n加 --write 才写回种子文件。')
    return
  }
  fs.writeFileSync(SEED_FILE, JSON.stringify(catalog))
  console.log(`\n已写回：${path.relative(ROOT, SEED_FILE)}`)
}

main()
