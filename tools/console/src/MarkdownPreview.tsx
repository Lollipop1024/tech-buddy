/**
 * 控制台预览用的受限 Markdown 渲染器，与小程序 AnswerContent 支持同一子集：
 * 标题、列表、代码块、表格、独立图片与行内粗体/代码。不解析 HTML，避免 XSS。
 */
import type { ReactNode } from 'react'

interface Piece {
  kind: 'heading' | 'paragraph' | 'bullet' | 'ordered' | 'code' | 'table' | 'image'
  text: string
  lang?: string
  headers?: string[]
  rows?: string[][]
  alt?: string
  src?: string
}

function splitTableRow(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim())
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line)
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

function isSafeImageSrc(src: string): boolean {
  return /^(https?:\/\/|\/|\.\/|\.\.\/|assets\/)/i.test(src)
}

/** 把原文切成展示片段；围栏与单元格内容逐字保留 */
function parseMarkdown(content: string): Piece[] {
  const pieces: Piece[] = []
  const lines = String(content || '').split(/\r?\n/)
  let codeLines: string[] | null = null
  let codeLang = ''
  let codeMarker = ''
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const trimmed = line.trim()
    const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      const marker = fence[1]
      if (codeLines === null) {
        codeLines = []
        codeMarker = marker
        codeLang = fence[2].trim()
      } else if (marker[0] === codeMarker[0]) {
        pieces.push({ kind: 'code', text: codeLines.join('\n'), lang: codeLang })
        codeLines = null
        codeLang = ''
        codeMarker = ''
      } else {
        codeLines.push(line)
      }
      continue
    }
    if (codeLines !== null) {
      codeLines.push(line)
      continue
    }
    if (!trimmed) continue

    if (trimmed.startsWith('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      const headers = splitTableRow(trimmed)
      const rows: string[][] = []
      index += 1
      while (index + 1 < lines.length && lines[index + 1].trim().startsWith('|')) {
        index += 1
        rows.push(splitTableRow(lines[index]))
      }
      pieces.push({ kind: 'table', text: trimmed, headers, rows })
      continue
    }

    const image = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(trimmed)
    if (image) {
      if (isSafeImageSrc(image[2])) pieces.push({ kind: 'image', text: trimmed, alt: image[1], src: image[2] })
      else pieces.push({ kind: 'paragraph', text: trimmed })
      continue
    }

    if (trimmed.startsWith('## ')) pieces.push({ kind: 'heading', text: trimmed.slice(3) })
    else if (trimmed.startsWith('# ')) pieces.push({ kind: 'heading', text: trimmed.slice(2) })
    else if (trimmed.startsWith('- ')) pieces.push({ kind: 'bullet', text: trimmed.slice(2) })
    else if (/^\d+\.\s/.test(trimmed)) pieces.push({ kind: 'ordered', text: trimmed.replace(/^\d+\.\s/, '') })
    else pieces.push({ kind: 'paragraph', text: trimmed })
  }
  if (codeLines !== null) pieces.push({ kind: 'code', text: codeLines.join('\n'), lang: codeLang })
  return pieces
}

/** 行内粗体与行内代码，其余按原文输出 */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = /(\*\*([^*]+)\*\*|`([^`]+)`)/g
  let lastIndex = 0
  let cursor = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(<span key={`${keyPrefix}-t${cursor}`}>{text.slice(lastIndex, match.index)}</span>)
    }
    if (match[2] !== undefined) {
      nodes.push(<strong key={`${keyPrefix}-b${cursor}`}>{match[2]}</strong>)
    } else if (match[3] !== undefined) {
      nodes.push(<code key={`${keyPrefix}-c${cursor}`} className='md-inline-code'>{match[3]}</code>)
    }
    lastIndex = pattern.lastIndex
    cursor += 1
  }
  if (lastIndex < text.length) nodes.push(<span key={`${keyPrefix}-e${cursor}`}>{text.slice(lastIndex)}</span>)
  return nodes
}

/** 内容块：与 src/types/knowledge.ts 的 ContentBlock 同形，控制台只读消费 */
interface PreviewBlock {
  id: string
  type: string
  body: string
  meta?: Record<string, string | number | boolean>
}

/**
 * 渲染受限 Markdown 原文。
 * 有 blocks 时按块分发：followup 用 details 折叠，未知类型平铺；
 * 无 blocks 时保持扁平解析，预览与端上 AnswerContent 的兼容路径一致。
 */
export default function MarkdownPreview({ content, blocks }: { content: string; blocks?: PreviewBlock[] }) {
  const renderPieces = (text: string, prefix: string) =>
    parseMarkdown(text).map((piece, index) => {
        const key = `${piece.kind}-${index}`
        switch (piece.kind) {
          case 'heading':
            return <h4 key={key}>{renderInline(piece.text, key)}</h4>
          case 'bullet':
          case 'ordered':
            return <li key={key}>{renderInline(piece.text, key)}</li>
          case 'code':
            return (
              <div key={key} className='md-code'>
                {piece.lang ? <span className='md-code-lang'>{piece.lang}</span> : null}
                <pre>{piece.text}</pre>
              </div>
            )
          case 'table':
            return (
              <div key={key} className='md-table-wrap'>
                <table className='md-table'>
                  <thead>
                    <tr>{(piece.headers || []).map((header, cellIndex) => <th key={cellIndex}>{header}</th>)}</tr>
                  </thead>
                  <tbody>
                    {(piece.rows || []).map((row, rowIndex) => (
                      <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          case 'image':
            return piece.src ? (
              <figure key={key} className='md-figure'>
                <img src={piece.src} alt={piece.alt || ''} />
                {piece.alt ? <figcaption>{piece.alt}</figcaption> : null}
              </figure>
            ) : (
              <p key={key}>{piece.text}</p>
            )
          default:
            return <p key={key}>{renderInline(piece.text, key)}</p>
        }
      })

  if (blocks?.length) {
    return (
      <div className='md-body'>
        {blocks.map((block, index) => {
          if (block.type === 'followup') {
            const rawTitle = block.meta?.title
            const title = typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle : '追问'
            return (
              <details key={block.id || index} className='md-followup'>
                <summary>{title}</summary>
                <div>{renderPieces(block.body, `followup-${index}`)}</div>
              </details>
            )
          }
          return <div key={block.id || index}>{renderPieces(block.body, `block-${index}`)}</div>
        })}
      </div>
    )
  }
  return <div className='md-body'>{renderPieces(content, 'flat')}</div>
}
