'use strict'
/**
 * 通用内容块词法解析（构建期，可独立测试）。
 *
 * 本模块是「新增内容类型不改解析器」的核心：只识别 `::: <type> {meta}` 容器语法，
 * 把 `<type>` 当不透明字符串，不内嵌任何业务分支。类型语义由 block-types.mjs 的
 * 注册表声明，端上渲染由对应渲染器承接。
 *
 * 设计约束：
 * - `answer` 等于各块 body 按原文顺序拼接（只剔除标记行），因此构建期基于 answer
 *   生成的 diagrams / highlightedBlocks 的全局 index 语义保持不变；
 * - codeStartIndex 统计所有围栏（含 mermaid，与 extractCodeBlocks 对齐），
 *   diagramStartIndex 只统计 mermaid 围栏（与 extractMermaidBlocks 对齐），
 *   端上分块渲染时用它们把块内局部序号换算成全局产物序号。
 */
import { parseBlockMeta } from './block-types.mjs'

/** 兼容 ``` 与 ~~~ 围栏；默认实现，调用方可复用 */
export function isFenceLine(line) {
  return /^\s{0,3}(`{3,}|~{3,})/.test(line)
}

/** 轻量哈希：仅在调用方未传入 hashFn 时为块 ID 提供稳定后缀 */
function defaultHash(text) {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/**
 * 识别扩展块标记行：`::: <type> {meta}` 开始，独立的 `:::` 结束。
 * 只接受行首的 ASCII 类型标签，避免把普通正文里的冒号误判为标记；
 * 标记在代码围栏内不生效（由调用方保证）。
 * @param {string} line - 原始正文行
 * @returns {{ type: string, metaRaw: string, isClose: boolean } | null} 标记信息，非标记为 null
 */
export function parseBlockMarker(line) {
  const trimmed = String(line).trim()
  if (/^:{3}$/.test(trimmed)) return { type: '', metaRaw: '', isClose: true }
  const matched = /^:{3}\s+([A-Za-z][\w-]*)(?:\s+(.*?))?\s*$/.exec(trimmed)
  if (!matched) return null
  return { type: matched[1], metaRaw: matched[2] || '', isClose: false }
}

/**
 * 把题目正文切成通用内容块，并生成与旧渲染器兼容的扁平 answer。
 * @param {string[]} lines - 文件全部行
 * @param {number} startLine - 正文起始 0-based 下标（含）
 * @param {number} endLineExclusive - 正文结束 0-based 下标（不含）
 * @param {object} options - 可选配置
 * @param {string} options.sourcePath - 源文件路径，仅用于告警定位
 * @param {string[]} options.warnings - 告警收集数组（原地追加）
 * @param {(text: string) => string} options.hashFn - 块 ID 哈希函数，默认使用内置 FNV-1a
 * @returns {{ answer: string, blocks: Array<object> }} 扁平正文与内容块数组
 */
export function splitContentBlocks(lines, startLine, endLineExclusive, options = {}) {
  const { sourcePath = '', warnings = [], hashFn = defaultHash } = options
  const blocks = []
  const answerLines = []
  let inFence = false
  let fenceMarker = ''
  let current = null
  let codeFenceCount = 0
  let mermaidFenceCount = 0

  /** 开启一个默认正文块，承载标记之外（或结束标记之后）的内容 */
  const openBody = (lineIndex) => ({
    type: 'body',
    meta: undefined,
    bodyLines: [],
    sourceLine: lineIndex + 1,
    codeStartIndex: codeFenceCount,
    diagramStartIndex: mermaidFenceCount
  })

  /** 收束当前块；空块不产出，避免标记之间只有空行时生成噪音数据 */
  const flush = () => {
    if (!current) return
    const body = current.bodyLines.join('\n').trim()
    if (body) {
      blocks.push({
        id: `${current.type}-${current.sourceLine}-${hashFn(body).slice(0, 10)}`,
        type: current.type,
        sourceLine: current.sourceLine,
        meta: current.meta,
        body,
        codeStartIndex: current.codeStartIndex,
        diagramStartIndex: current.diagramStartIndex
      })
    }
    current = null
  }

  current = openBody(startLine)
  for (let index = startLine; index < endLineExclusive; index += 1) {
    const line = lines[index]
    const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)

    if (fence) {
      if (!inFence) {
        inFence = true
        fenceMarker = fence[1][0]
        codeFenceCount += 1
        if (fence[2].trim().toLowerCase() === 'mermaid') mermaidFenceCount += 1
      } else if (fence[1][0] === fenceMarker) {
        inFence = false
        fenceMarker = ''
      }
      current.bodyLines.push(line)
      answerLines.push(line)
      continue
    }
    if (inFence) {
      current.bodyLines.push(line)
      answerLines.push(line)
      continue
    }

    const marker = parseBlockMarker(line)
    if (marker) {
      flush()
      if (marker.isClose) {
        // 结束标记之后的内容仍归正文块，保证后续行不会丢失。
        current = openBody(index)
      } else {
        current = {
          type: marker.type,
          meta: parseBlockMeta(marker.metaRaw),
          bodyLines: [],
          sourceLine: index + 1,
          codeStartIndex: codeFenceCount,
          diagramStartIndex: mermaidFenceCount
        }
      }
      continue
    }
    current.bodyLines.push(line)
    answerLines.push(line)
  }
  if (current && current.type !== 'body') {
    warnings.push(`${sourcePath}:${current.sourceLine}: 扩展块 ::: ${current.type} 未闭合，已按到题尾处理`)
  }
  flush()

  // 去掉正文末尾用于分隔章节的孤立 ---，与原有 chunkText 行为保持一致。
  const answer = answerLines.join('\n').trim().replace(/(?:\r?\n)*---\s*$/, '').trim()
  return { answer, blocks }
}
