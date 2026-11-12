// parse-md.mjs —— 本地 CLI（首次批量导入用，§4.10.3 / §4.11.2）
// 用法：node scripts/parse-md.mjs   （默认扫描当前目录 A-*.md）
import fs from 'node:fs'
import path from 'node:path'
import { parseDocument } from './parser-core.mjs'

const SRC_DIR = process.env.SRC_DIR || '.'
const files = fs
  .readdirSync(SRC_DIR)
  .filter((f) => /^A-.*\.md$/i.test(f))

const allQuestions = []
const reports = []

for (const f of files) {
  const md = fs.readFileSync(path.join(SRC_DIR, f), 'utf8')
  const { questions, report } = parseDocument(md, { fileName: f })
  allQuestions.push(...questions)
  reports.push(report)
  console.log(`[parse] ${f} -> ${questions.length} questions`)
}

fs.writeFileSync('questions.json', JSON.stringify(allQuestions, null, 2))
fs.writeFileSync('report.json', JSON.stringify(reports, null, 2))
console.log(`[done] total ${allQuestions.length} questions, ${files.length} files`)
