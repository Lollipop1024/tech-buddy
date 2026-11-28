'use strict'
/**
 * 构建期代码高亮产物生成。
 *
 * 触发方式：node scripts/render-highlight.mjs [--seed]
 *   - 默认读取 scripts/_gen/parsed-entries.json，输出 scripts/_gen/highlight.json；
 *   - 无解析产物时回退读取 src/mock/knowledge-catalog.json；
 *   - --seed 时把结果写回本地种子，供离线/兜底数据源使用。
 *
 * 输入 schema：{ entries: Array<{ id: string, answer: string }> }
 * 输出 schema：{ version, rendererVersion, entries: Record<entryId, HighlightedBlock[]> }
 * 依赖集合：scripts/lib/code-highlight.mjs + highlight.js（仅构建期），不访问网络。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { HIGHLIGHT_VERSION, extractCodeBlocks, highlightCodeBlock } from './lib/code-highlight.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const GEN_DIR = path.join(ROOT, 'scripts', '_gen')
const PARSED_INPUT = path.join(GEN_DIR, 'parsed-entries.json')
const SEED_INPUT = path.join(ROOT, 'src', 'mock', 'knowledge-catalog.json')
const OUTPUT = path.join(GEN_DIR, 'highlight.json')
/**
 * 单条最多高亮的代码块数。
 * 与云函数 catalog.js 的 MAX_HIGHLIGHTED_BLOCKS(50) 对齐：构建期多产出会被云端丢弃，
 * 少产出会让条目内部分代码块没有高亮。两端一致后，条目内全部代码块都能拿到产物。
 */
const MAX_BLOCKS_PER_ENTRY = 50

/**
 * 判断条目是否已带高亮产物；用于区分「源里没有该条目」与「源里有但无高亮」。
 * @param {object} entry - 种子条目
 * @returns {boolean} 是否已有高亮产物
 */
function hasHighlight(entry) {
  return Array.isArray(entry.highlightedBlocks) && entry.highlightedBlocks.length > 0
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
    const allBlocks = extractCodeBlocks(entry.answer)
    if (!allBlocks.length) continue
    blockCount += allBlocks.length
    // 严格按围栏出现顺序取前 MAX_BLOCKS_PER_ENTRY 块。
    // 旧逻辑「有语言标识优先」会把无语言块挤到队尾并在超限时丢弃，
    // 造成多代码块条目里靠后的块（常是无语言的输出示例）突然没有高亮。
    // 稳定顺序与端上 parseAnswer 的 codeIndex 一一对应，便于定位与排查。
    const blocks = allBlocks.slice(0, MAX_BLOCKS_PER_ENTRY)
    const highlighted = []
    for (const block of blocks) {
      const result = highlightCodeBlock(block.code, block.lang)
      if (!result) {
        console.warn(`[highlight] 跳过无法高亮的片段：${entry.id}#${block.index}`)
        continue
      }
      highlighted.push({
        index: block.index,
        lang: result.lang,
        tokens: result.tokens,
        rendererVersion: HIGHLIGHT_VERSION
      })
      renderedCount += 1
    }
    if (highlighted.length) byId[entry.id] = highlighted
  }

  const output = {
    version: '1.0.0',
    rendererVersion: HIGHLIGHT_VERSION,
    generatedAt: new Date().toISOString(),
    entries: byId
  }
  fs.mkdirSync(GEN_DIR, { recursive: true })
  // 合并写入而非整体覆盖：解析可能只覆盖部分方向（按勾选文件），整体覆盖会
  // 清掉其它方向此前生成的高亮产物，导致那些方向的数据包丢失高亮。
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
      // 若对未出现的条目执行 delete，会误删种子里已有的高亮产物。
      if (!byId[entry.id] && !hasHighlight(entry)) continue
      const highlighted = byId[entry.id]
      if (highlighted?.length) {
        entry.highlightedBlocks = highlighted
        changed += 1
      } else {
        delete entry.highlightedBlocks
      }
    }
    fs.writeFileSync(SEED_INPUT, JSON.stringify(seed))
    console.log(`[highlight] 本地种子已更新：${changed} 条`)
  }

  console.log(`[highlight] 源：${path.relative(ROOT, source)}；代码块 ${blockCount} 个，产物 ${renderedCount} 个`)
  console.log(`[highlight] 输出：${path.relative(ROOT, OUTPUT)}`)
}

main()
