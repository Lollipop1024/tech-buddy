'use strict'
/**
 * 从完整目录产物（scripts/_gen/catalog-index.json）按方向导出单方向数据包。
 *
 * 用途：控制台下载端点只给整包，当需要对每个方向单独发布、或旧数据包缺题目时，
 * 用本脚本从当前完整解析结果重新生成 4 个单方向包，格式与控制台下载一致：
 *   { version, manifest, catalog }
 * 每个包只含该方向的 entries / sections / categories / directions，
 * 管理台「批量导入数据包」会逐包走 replaceDirection，互不覆盖其它方向。
 *
 * 用法：node scripts/export-direction-packages.mjs [输出目录]
 *   默认输出到桌面 tech-buddy 目录，覆盖同名 *-dataset-<date>.json 之外的本次日期包。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const GEN_DIR = path.join(ROOT, 'scripts', '_gen')
const CATALOG = path.join(GEN_DIR, 'catalog-index.json')
const MANIFEST = path.join(GEN_DIR, 'manifest.json')

const targetDir = process.argv[2] || 'C:/Users/Lollipop/Desktop/tech-buddy'

if (!fs.existsSync(CATALOG)) {
  console.error('缺少 scripts/_gen/catalog-index.json，请先执行解析与构建')
  process.exit(1)
}

const catalog = JSON.parse(fs.readFileSync(CATALOG, 'utf8'))
const manifestAll = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : {}
const entries = catalog.entries || []
const sections = catalog.sections || []
const categories = catalog.categories || []
const directions = catalog.directions || []
const ids = [...new Set(entries.map((item) => item.directionId).filter(Boolean))]

const date = String(manifestAll.generatedAt || new Date().toISOString()).slice(0, 10).replace(/-/g, '')
fs.mkdirSync(targetDir, { recursive: true })

for (const directionId of ids) {
  const dirEntries = entries.filter((item) => item.directionId === directionId)
  const sectionIds = new Set(dirEntries.map((item) => item.sectionId))
  const dirSections = sections.filter((item) => item.directionId === directionId || sectionIds.has(item.id))
  const dirCategories = categories.filter((item) => sectionIds.has(item.id))
  const dirDirections = directions.filter((item) => item.id === directionId)

  const catalogForDir = {
    meta: catalog.meta,
    categories: dirCategories,
    entries: dirEntries,
    directions: dirDirections,
    sections: dirSections
  }
  const manifest = {
    ...manifestAll,
    generatedAt: new Date().toISOString(),
    directions: dirDirections,
    sections: dirSections.length,
    entries: dirEntries.length,
    files: { catalog: 'catalog-index.json' }
  }
  const fileName = `tech-buddy-${directionId}-dataset-${date}.json`
  fs.writeFileSync(path.join(targetDir, fileName), JSON.stringify({ version: '1.0.0', manifest, catalog: catalogForDir }, null, 2))
  console.log(`${fileName}: ${dirEntries.length} 条, ${dirSections.length} 章节`)
}

console.log(`共导出 ${ids.length} 个方向包到 ${targetDir}`)
