'use strict'
/**
 * 迁移第二步：把错放在「章节标题之后、首题之前」的追问块移回所属题目末尾。
 *
 * 这些追问原本属于上一道题的「深化与扩展」，但源文档把章节标题插在了它们之前，
 * 解析器按章节边界切分时不会把它们归入任何题目，导致内容丢失。
 * 修复只移动整段（深化与扩展标题 + 正文 + followup 块），不改写任何一行内容。
 *
 * 用法：node scripts/fix-misplaced-followups.mjs [--write]
 * 不带 --write 时只输出移动计划。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SOURCE_DIR = process.env.INTERVIEW_SOURCE_DIR || 'C:/Users/Lollipop/Nutstore/1/Lollipop/面试'
const BACKUP_DIR = path.join(ROOT, 'scripts', '_gen', 'enhanced-backup')
const WRITE = process.argv.includes('--write')
const TARGETS = [
  { file: '2.后端-增强版.md', profile: 'part' },
  { file: '4.场景题-增强版.md', profile: 'part' }
]

/** 章节标题：part 型 H1「第X部分：」 */
const SECTION = /^# 第[一二三四五六七八九十百]+部分[：:]/
/** 题目标题：part 型 H2，解析器的 entryLevel */
const ENTRY = /^##\s/
/** 待移动的扩展小节标题 */
const DEEP_DIVE = /^### 深化与扩展\s*$/

/**
 * 找出所有错放的追问块并给出移动计划。
 * @param {string[]} lines - 文档行数组
 * @returns {Array<{start:number,end:number,insertAt:number,title:string}>} 移动计划（闭区间，0-based）
 */
export function findMisplacedBlocks(lines) {
  const plans = []
  for (let index = 0; index < lines.length; index += 1) {
    if (!lines[index].startsWith('::: followup ')) continue
    let section = -1
    let entry = -1
    for (let before = index - 1; before >= 0; before -= 1) {
      if (entry < 0 && ENTRY.test(lines[before])) entry = before
      if (section < 0 && SECTION.test(lines[before])) section = before
      if (section >= 0 && entry >= 0) break
    }
    // 章节标题比题目更近 → 块落在章节说明区，不属于任何题目。
    if (section < 0 || entry >= section) continue
    let start = section + 1
    for (let before = index - 1; before > section; before -= 1) {
      if (DEEP_DIVE.test(lines[before])) {
        start = before
        break
      }
    }
    let end = index
    while (end < lines.length && lines[end].trim() !== ':::') end += 1
    if (end >= lines.length) continue
    plans.push({ start, end, insertAt: section, title: lines[index] })
  }
  return plans
}

/** 应用移动计划：从后往前处理，避免前面的插入影响后续行号 */
export function applyMoves(lines, plans) {
  const result = [...lines]
  const sorted = [...plans].sort((left, right) => right.insertAt - left.insertAt)
  for (const plan of sorted) {
    const block = result.splice(plan.start, plan.end - plan.start + 1)
    result.splice(plan.insertAt, 0, ...block)
  }
  return result
}

function main() {
  if (WRITE) fs.mkdirSync(BACKUP_DIR, { recursive: true })
  for (const { file } of TARGETS) {
    const filePath = path.join(SOURCE_DIR, file)
    if (!fs.existsSync(filePath)) {
      console.error(`[SKIP] ${filePath}`)
      continue
    }
    const before = fs.readFileSync(filePath, 'utf8')
    const lines = before.split(/\r?\n/)
    const plans = findMisplacedBlocks(lines)
    console.log(`${file}: 错放追问块 ${plans.length}`)
    for (const plan of plans) console.log(`  L${plan.start + 1}-${plan.end + 1} → 移到 L${plan.insertAt + 1} 之前：${plan.title.slice(0, 70)}`)
    if (!WRITE || !plans.length) continue
    fs.writeFileSync(path.join(BACKUP_DIR, file.replace(/\.md$/, '.pre-move.bak')), before)
    fs.writeFileSync(filePath, applyMoves(lines, plans).join('\n'))
  }
  console.log(WRITE ? '已写入' : '演练模式（加 --write 生效）')
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : ''
if (invokedPath === fileURLToPath(import.meta.url)) main()
