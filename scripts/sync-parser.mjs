// sync-parser.mjs —— 把唯一解析源码同步到云函数目录（云函数目录隔离，无法跨目录 require）
// 部署 admin 云函数前必须执行：npm run sync:parser
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const ROOT = process.cwd()
const SRC = path.join(ROOT, 'scripts', 'parser-core.cjs')
const DST = path.join(ROOT, 'cloudfunctions', 'admin', 'parser-core.cjs')

const content = fs.readFileSync(SRC)
fs.mkdirSync(path.dirname(DST), { recursive: true })
fs.writeFileSync(DST, content)

const mirror = fs.readFileSync(DST)
if (!content.equals(mirror)) {
  console.error('[sync] 同步校验失败：两端内容不一致')
  process.exit(1)
}
const hash = crypto.createHash('sha256').update(content).digest('hex')
console.log(
  `[sync] scripts/parser-core.cjs -> cloudfunctions/admin/parser-core.cjs ` +
    `(${content.length} bytes, sha256 ${hash.slice(0, 16)})`
)
