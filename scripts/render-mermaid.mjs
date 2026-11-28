'use strict'
/**
 * 构建期 Mermaid 预渲染：把 answer 中的 mermaid 围栏转换成可随目录发布的 SVG data URI。
 *
 * 触发方式：node scripts/render-mermaid.mjs [--seed]
 *   - 默认读取 scripts/_gen/parsed-entries.json（解析脚本产物），输出 scripts/_gen/diagrams.json；
 *   - 若无解析产物则回退读取 src/mock/knowledge-catalog.json，便于单独刷新种子数据；
 *   - --seed 时把结果同时写回本地种子 JSON，供小程序离线/兜底数据源使用。
 *
 * 输入 schema：{ entries: Array<{ id: string, answer: string }> }
 * 输出 schema：{ version, rendererVersion, generatedAt, entries: Record<entryId, MermaidDiagram[]> }
 * 依赖集合：scripts/lib/mermaid-lite.mjs（零 npm 依赖），不访问云数据库或网络。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { RENDERER_VERSION, extractMermaidBlocks, renderMermaid } from './lib/mermaid-lite.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const GEN_DIR = path.join(ROOT, 'scripts', '_gen')
const PARSED_INPUT = path.join(GEN_DIR, 'parsed-entries.json')
const SEED_INPUT = path.join(ROOT, 'src', 'mock', 'knowledge-catalog.json')
const OUTPUT = path.join(GEN_DIR, 'diagrams.json')

/**
 * 判断条目是否已带图表产物；用于区分「源里没有该条目」与「源里有但无图表」。
 * @param {object} entry - 种子条目
 * @returns {boolean} 是否已有图表产物
 */
function hasDiagram(entry) {
  return Array.isArray(entry.diagrams) && entry.diagrams.length > 0
}

/**
 * 读取 JSON 文件；文件缺失或内容非法时返回空对象（不阻断渲染流程）。
 * @param {string} file - JSON 文件路径
 * @returns {object} 解析结果；异常时为 {}
 */
function readJsonSafe(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    return {}
  }
}

/** 读取条目源：优先本次解析产物，缺失时用本地种子 */
function readEntries() {
  if (fs.existsSync(PARSED_INPUT)) {
    const parsed = JSON.parse(fs.readFileSync(PARSED_INPUT, 'utf8'))
    return { entries: parsed.entries || [], source: PARSED_INPUT }
  }
  const seed = JSON.parse(fs.readFileSync(SEED_INPUT, 'utf8'))
  return { entries: seed.entries || [], source: SEED_INPUT }
}

function main() {
  const { entries, source } = readEntries()
  const byId = {}
  let blockCount = 0
  let renderedCount = 0

  for (const entry of entries) {
    if (!entry || typeof entry.id !== 'string' || typeof entry.answer !== 'string') continue
    const blocks = extractMermaidBlocks(entry.answer)
    if (!blocks.length) continue
    blockCount += blocks.length
    const diagrams = []
    blocks.forEach((code, index) => {
      const diagram = renderMermaid(code)
      if (!diagram) {
        // 不支持的语法不生成产物，端上按源码展示；此处仅记录以便构建日志定位。
        console.warn(`[mermaid] 跳过无法渲染的片段：${entry.id}#${index}`)
        return
      }
      diagrams.push({ index, ...diagram })
      renderedCount += 1
    })
    if (diagrams.length) byId[entry.id] = diagrams
  }

  const output = {
    version: '1.0.0',
    rendererVersion: RENDERER_VERSION,
    generatedAt: new Date().toISOString(),
    entries: byId
  }
  fs.mkdirSync(GEN_DIR, { recursive: true })
  // 合并写入而非整体覆盖：解析可能只覆盖部分方向（按勾选文件），整体覆盖会
  // 清掉其它方向此前生成的图表产物，导致那些方向的数据包丢失高亮与图表。
  const merged = readJsonSafe(OUTPUT)
  merged.entries = { ...(merged.entries || {}), ...byId }
  merged.version = output.version
  merged.rendererVersion = output.rendererVersion
  merged.generatedAt = output.generatedAt
  fs.writeFileSync(OUTPUT, JSON.stringify(merged))

  if (process.argv.includes('--seed')) {
    const seed = JSON.parse(fs.readFileSync(SEED_INPUT, 'utf8'))
    let changed = 0
    for (const entry of seed.entries || []) {
      // 只处理本次源里出现过的条目：源可能是解析产物（只覆盖部分条目），
      // 若对未出现的条目执行 delete，会误删种子里已有的图表产物。
      if (!byId[entry.id] && !hasDiagram(entry)) continue
      const diagrams = byId[entry.id]
      if (diagrams?.length) {
        entry.diagrams = diagrams
        changed += 1
      } else {
        delete entry.diagrams
      }
    }
    fs.writeFileSync(SEED_INPUT, JSON.stringify(seed))
    console.log(`[mermaid] 本地种子已更新：${changed} 条`)
  }

  console.log(`[mermaid] 源：${path.relative(ROOT, source)}；片段 ${blockCount} 个，产物 ${renderedCount} 个`)
  console.log(`[mermaid] 输出：${path.relative(ROOT, OUTPUT)}`)
}

main()
