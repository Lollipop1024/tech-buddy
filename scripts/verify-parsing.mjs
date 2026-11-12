// verify-parsing.mjs —— 真实题库回归验证（§4.9 / §4.11）
// 用法：node scripts/verify-parsing.mjs                     （扫描当前目录 A-*.md）
//       node scripts/verify-parsing.mjs <源仓目录>
//       SRC_DIR=<源仓目录> node scripts/verify-parsing.mjs
// 校验：每份文档都能解析、题目 id 全局唯一、无 skipped 文档。
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { parseDocument } = require('./parser-core.cjs')

const SRC_DIR = process.env.SRC_DIR || process.argv[2] || '.'
const files = fs.readdirSync(SRC_DIR).filter((f) => /^A-.*\.md$/i.test(f))

if (!files.length) {
  console.error('[verify] 未找到 A-*.md，请设置 SRC_DIR 指向题库源仓')
  process.exit(1)
}

const all = []
let skipped = 0
for (const f of files) {
  const md = fs.readFileSync(path.join(SRC_DIR, f), 'utf8')
  const { questions, report } = parseDocument(md, { fileName: f })
  all.push(...questions)
  if (report.skipped) skipped += 1
  console.log(
    `[verify] ${f.padEnd(42)} ${String(questions.length).padStart(4)} 题  ` +
      `${report.family.padEnd(13)} qa=${report.qaCount} trap=${report.trapCount} ` +
      `knowledge=${report.knowledgeCount} warnings=${report.warnings.length}` +
      (report.skipped ? '  <SKIPPED>' : '')
  )
}

const uniqueIds = new Set(all.map((q) => q.id)).size
const withAnswer = all.filter((q) => q.answer).length
const statuses = [...new Set(all.map((q) => q.status))].join(',')
console.log(
  `[verify] 合计 ${all.length} 题 / ${files.length} 文档；唯一 id ${uniqueIds}；` +
    `含答案 ${withAnswer}；status=${statuses}；skipped 文档 ${skipped}`
)

if (uniqueIds !== all.length) {
  console.error('[verify] FAILED：题目 id 存在冲突')
  process.exit(1)
}
if (skipped > 0) {
  console.error(`[verify] FAILED：${skipped} 份文档解析结果为空`)
  process.exit(1)
}
console.log('[verify] PASSED')
