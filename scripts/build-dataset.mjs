'use strict'
/**
 * 数据集构建：把确定性解析结果打包成小程序可直接导入发布的单包目录。
 * 内容只有原文与四方向/章节结构，不生成任何派生内容或条目分包。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const GEN_DIR = path.join(ROOT, 'scripts', '_gen')
const INPUT = path.join(GEN_DIR, 'parsed-entries.json')
const DIAGRAMS_INPUT = path.join(GEN_DIR, 'diagrams.json')
const HIGHLIGHT_INPUT = path.join(GEN_DIR, 'highlight.json')

/** 自动摘要：仅取原文开头的-readable 片段，列表展示时可按需隐藏 */
function summarize(text, max = 80) {
  const value = String(text || '')
    .replace(/[#*`>\[\]()]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return value.length > max ? `${value.slice(0, max)}…` : value
}

function main() {
  if (!fs.existsSync(INPUT)) {
    console.error(`缺少 ${INPUT}，请先执行 npm run parse:entries`)
    process.exitCode = 1
    return
  }
  const parsed = JSON.parse(fs.readFileSync(INPUT, 'utf8'))
  const diagrams = fs.existsSync(DIAGRAMS_INPUT)
    ? JSON.parse(fs.readFileSync(DIAGRAMS_INPUT, 'utf8'))
    : { rendererVersion: '', entries: {} }
  const diagramMap = new Map(Object.entries(diagrams.entries || {}))
  const highlights = fs.existsSync(HIGHLIGHT_INPUT)
    ? JSON.parse(fs.readFileSync(HIGHLIGHT_INPUT, 'utf8'))
    : { rendererVersion: '', entries: {} }
  const highlightMap = new Map(Object.entries(highlights.entries || {}))
  const directions = parsed.directions || []
  const sections = parsed.sections || []
  const entries = parsed.entries || []

  const categoryMap = new Map()
  for (const section of sections) {
    categoryMap.set(section.id, {
      id: section.id,
      name: section.title,
      summary: `方向：${directions.find((item) => item.id === section.directionId)?.name || section.directionId}`,
      order: section.order,
      icon: 'bookopen.svg'
    })
  }

  const orderCounter = new Map()
  const catalogEntries = entries.map((entry) => {
    const categoryId = entry.sectionId
    if (!categoryMap.has(categoryId)) {
      categoryMap.set(categoryId, {
        id: categoryId,
        name: '其他',
        summary: '未归类内容',
        order: 999,
        icon: 'bookopen.svg'
      })
    }
    const nextOrder = (orderCounter.get(categoryId) || 0) + 1
    orderCounter.set(categoryId, nextOrder)
    return {
      id: entry.id,
      categoryId,
      title: entry.title,
      summary: summarize(entry.answer),
      answer: entry.answer,
      // 通用内容块：追问等扩展内容随正文一起打包；旧产物无此字段时保持 undefined。
      blocks: entry.blocks || undefined,
      tags: entry.tags || [],
      order: nextOrder,
      minutes: entry.minutes,
      updatedAt: entry.updatedAt,
      source: entry.source,
      sourceHash: entry.sourceHash,
      directionId: entry.directionId,
      sectionId: entry.sectionId,
      sectionTitle: entry.sectionTitle,
      referenceCategoryId: entry.referenceCategoryId || undefined,
      diagrams: diagramMap.get(entry.id) || undefined,
      highlightedBlocks: highlightMap.get(entry.id) || undefined
    }
  })

  const catalog = {
    meta: {
      title: 'Tech Buddy 面试知识库',
      description: '按前端、后端、AI、场景四个方向整理的面试知识点',
      updatedAt: new Date().toISOString().slice(0, 10),
      schemaVersion: '1.0.0'
    },
    categories: [...categoryMap.values()].sort((a, b) => a.order - b.order),
    entries: catalogEntries,
    directions,
    sections
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    version: '2.0.0',
    schemaVersion: '1.0.0',
    sourceHashVersion: 'cyrb53',
    mermaidRendererVersion: diagrams.rendererVersion || undefined,
    highlightRendererVersion: highlights.rendererVersion || undefined,
    directions,
    sections: sections.length,
    entries: catalogEntries.length,
    files: { catalog: 'catalog-index.json' }
  }

  fs.mkdirSync(GEN_DIR, { recursive: true })
  fs.writeFileSync(path.join(GEN_DIR, 'catalog-index.json'), JSON.stringify(catalog, null, 2))
  fs.writeFileSync(path.join(GEN_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2))
  // 下载端点直接读取此文件，保证下载内容只包含本次构建声明的数据。
  fs.writeFileSync(
    path.join(GEN_DIR, 'dataset-bundle.json'),
    JSON.stringify({ version: '1.0.0', manifest, catalog })
  )

  // 清理旧版按方向拆分的条目分包，避免下载端点把历史残留打包进去。
  for (const name of ['dataset-entry-packages', 'entry-packages']) {
    const dir = path.join(GEN_DIR, name)
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true })
  }

  console.log(`dataset built: ${catalogEntries.length} entries, ${sections.length} sections`)
}

main()
