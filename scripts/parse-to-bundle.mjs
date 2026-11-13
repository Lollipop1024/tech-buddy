/**
 * parse-to-bundle.mjs —— L0 离线 CLI（docs/data-model.md §9）
 * 把真实题库 Markdown（A-*.md）经 parser-core 解析、bundle-adapter 适配，
 * 产出符合 BundleManifest 契约的 bundle-<docId>.json，供 replaceBundle 注入。
 *
 * 用法：node scripts/parse-to-bundle.mjs              （默认扫描 ./fixtures/corpus）
 *       SRC_DIR=<目录> node scripts/parse-to-bundle.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { markdownToBundle } from './_gen/shared.mjs'

const SRC_DIR = process.env.SRC_DIR || path.join(process.cwd(), 'fixtures', 'corpus')
const OUT_DIR = process.env.OUT_DIR || SRC_DIR

if (!fs.existsSync(SRC_DIR)) {
  console.error(`[bundle] 源目录不存在：${SRC_DIR}`)
  process.exit(1)
}

const files = fs.readdirSync(SRC_DIR).filter((f) => /^A-.*\.md$/i.test(f))
if (!files.length) {
  console.error('[bundle] 未找到 A-*.md，请设置 SRC_DIR 指向题库源仓')
  process.exit(1)
}

fs.mkdirSync(OUT_DIR, { recursive: true })
const reports = []
for (const f of files) {
  const md = fs.readFileSync(path.join(SRC_DIR, f), 'utf8')
  const { bundle, report } = markdownToBundle(md, { fileName: f })
  const out = path.join(OUT_DIR, `bundle-${bundle.docId}.json`)
  fs.writeFileSync(out, JSON.stringify(bundle, null, 2))
  reports.push(report)
  console.log(
    `[bundle] ${f} -> ${out}  bank=${bundle.counts.units} quiz=${bundle.counts.quiz} ` +
      `skipped=${bundle.counts.skipped} topics=${bundle.counts.topics}`
  )
}
fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(reports, null, 2))
console.log(`[bundle] done: ${files.length} 文档 -> ${OUT_DIR}`)
