/**
 * 答案正文渲染：docs/data-model.md §4 定义的受限 Markdown 子集。
 * 支持小节标题、列表、代码块、表格、独立图片与行内粗体/代码；不解析 HTML，避免 XSS。
 * 原文由 scripts/parse-interview-md.mjs 逐字保留，本组件只做展示，不改写内容。
 */
import { Image, ScrollView, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import ThemeIcon from '@/components/design/ThemeIcon'
import { HIGHLIGHT_RENDERER_VERSION } from '@/types/knowledge'
import type { ContentBlock, HighlightedBlock, MermaidDiagram } from '@/types/knowledge'
import { highlightCode } from '@/utils/code-highlight'
import MermaidBlock from './MermaidBlock'
import styles from './AnswerContent.module.scss'

/** 解析后的答案片段 */
interface AnswerPiece {
  kind: 'heading' | 'paragraph' | 'bullet' | 'ordered' | 'divider' | 'code' | 'mermaid' | 'table' | 'image' | 'quote'
  text: string
  lang?: string
  /** 标题层级 1~6 */
  level?: number
  /** 有序列表在原文中的序号，避免使用片段全局下标 */
  orderNumber?: number
  /** mermaid 片段在 answer 中的序号，用于匹配 diagrams[index] */
  diagramIndex?: number
  /** 代码块在 answer 中的序号，用于匹配 highlightedBlocks[index] */
  codeIndex?: number
  headers?: string[]
  rows?: string[][]
  alt?: string
  src?: string
}

/** 拆分表格行：去掉首尾竖线，保留单元格原文 */
function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())
}

/** 判断是否为 Markdown 表格分隔行（如 | --- | :---: |） */
function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line)
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

/** 图片地址白名单：只允许 http(s)、站内绝对路径、相对路径与 assets 前缀 */
function isSafeImageSrc(src: string): boolean {
  return /^(https?:\/\/|\/|\.\/|\.\.\/|assets\/)/i.test(src)
}

/**
 * 把受限 Markdown 文本切成片段；围栏内逐字保留，表格与图片按结构提取。
 * 分块渲染时传入偏移，把块内局部围栏序号换算成 answer 全文中的全局序号，
 * 从而继续命中构建期按全局序号生成的 diagrams / highlightedBlocks。
 * @param answer - 块内受限 Markdown 原文
 * @param codeOffset - 该块之前已出现的代码围栏数（含 mermaid 占位）
 * @param diagramOffset - 该块之前已出现的 mermaid 围栏数
 */
function parseAnswer(answer: string, codeOffset = 0, diagramOffset = 0): AnswerPiece[] {
  const pieces: AnswerPiece[] = []
  const lines = answer.split(/\r?\n/)
  let codeLines: string[] | null = null
  let codeLang = ''
  let codeMarker = ''
  let mermaidIndex = 0
  let codeIndex = 0
  // 围栏结束时统一生成片段：mermaid 块与代码高亮产物各自独立编号，与构建期一一对应。
  const pushCodePiece = () => {
    const isMermaid = codeLang.trim().toLowerCase() === 'mermaid'
    const currentCodeIndex = codeOffset + codeIndex++
    pieces.push({
      kind: isMermaid ? 'mermaid' : 'code',
      text: codeLines?.join('\n') ?? '',
      lang: codeLang,
      diagramIndex: isMermaid ? diagramOffset + mermaidIndex++ : undefined,
      codeIndex: isMermaid ? undefined : currentCodeIndex
    })
  }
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
        pushCodePiece()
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

    // 表格：表头行 + 分隔行 + 若干数据行；单元格文本不做任何改写。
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

    // 独立图片行；不安全地址按原文展示，避免加载脚本类资源。
    const image = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(trimmed)
    if (image) {
      const alt = image[1]
      const src = image[2]
      if (isSafeImageSrc(src)) pieces.push({ kind: 'image', text: trimmed, alt, src })
      else pieces.push({ kind: 'paragraph', text: trimmed })
      continue
    }

    // 块引用：连续的 > 行合并为一条引用片段，去掉 > 前缀后展示。
    // 原文 answer 逐字保留（解析脚本不改原文），仅在展示层还原引用语义，
    // 避免把 Markdown 的 > 当成正文字符直接暴露给读者。
    const quote = /^>\s?(.*)$/.exec(trimmed)
    if (quote) {
      const quoteLines = [quote[1]]
      // 向后合并紧邻的引用行；空行或普通行结束引用块。
      while (index + 1 < lines.length) {
        const next = /^>\s?(.*)$/.exec(lines[index + 1].trim())
        if (!next) break
        index += 1
        quoteLines.push(next[1])
      }
      pieces.push({ kind: 'quote', text: quoteLines.join('\n') })
      continue
    }

    // 标题：支持 # ~ ###### 全部层级，层级写入片段由渲染端选择样式。
    const heading = /^(#{1,6})\s+(.+)$/.exec(trimmed)
    if (heading) {
      pieces.push({ kind: 'heading', text: heading[2].trim(), level: heading[1].length })
      continue
    }
    // 水平分隔线：至少 3 个连续 - / * / _，整行无其他内容。
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      pieces.push({ kind: 'divider', text: trimmed })
      continue
    }
    const unordered = /^[-*+]\s+(.+)$/.exec(trimmed)
    const ordered = /^(\d+)[.、]\s+(.+)$/.exec(trimmed)
    if (unordered) pieces.push({ kind: 'bullet', text: unordered[1].trim() })
    else if (ordered) pieces.push({ kind: 'ordered', text: ordered[2].trim(), orderNumber: Number(ordered[1]) })
    else pieces.push({ kind: 'paragraph', text: trimmed })
  }
  if (codeLines !== null) pushCodePiece()
  return pieces
}

/**
 * 链接点击：小程序内不直接打开外部页面，复制 URL 并给出中文提示。
 * 仅 http(s) 地址会被识别为可点击链接，其余协议按原文展示，避免脚本类链接。
 * @param url - 已通过白名单校验的链接地址
 */
async function handleLinkPress(url: string): Promise<void> {
  try {
    await Taro.setClipboardData({ data: url })
    Taro.showToast({ title: '链接已复制', icon: 'none' })
  } catch {
    Taro.showToast({ title: '复制链接失败', icon: 'none' })
  }
}

/**
 * 行内标记：**粗体**、`行内代码`、[链接](url)，其余按原文输出。
 *
 * 表头是 `--primary` 实心底 + `--on-primary` 文字，普通行内代码（浅灰底 + 洋红字）
 * 压在实心底上对比度趋近于零（如 `Vue 2（Object.defineProperty）`）。
 * 因此表头调用时传 `onHeader=true`，行内代码/粗体/链接切换到与表头底色强反差的样式。
 *
 * @param text - 单行文本（表格单元格也复用本函数）
 * @param keyPrefix - 稳定 key 前缀
 * @param onHeader - 是否处于实心主色表头内，决定行内标记的配色
 */
function renderInline(text: string, keyPrefix: string, onHeader = false): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\))/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let cursor = 0
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(<Text key={`${keyPrefix}-t${cursor}`}>{text.slice(lastIndex, match.index)}</Text>)
    if (match[2] !== undefined) {
      nodes.push(<Text key={`${keyPrefix}-b${cursor}`} className={onHeader ? styles.boldOnHeader : styles.bold}>{match[2]}</Text>)
    } else if (match[3] !== undefined) {
      nodes.push(
        <Text key={`${keyPrefix}-c${cursor}`} className={onHeader ? styles.inlineCodeOnHeader : styles.inlineCode}>
          {match[3]}
        </Text>
      )
    } else if (match[4] !== undefined) {
      const url = match[5]
      if (/^https?:\/\//i.test(url)) {
        nodes.push(
          <Text
            key={`${keyPrefix}-l${cursor}`}
            className={onHeader ? styles.linkOnHeader : styles.link}
            onClick={() => void handleLinkPress(url)}
          >
            {match[4]}
          </Text>
        )
      } else {
        // 非 http(s) 链接保留原文，不赋予可点击样式。
        nodes.push(<Text key={`${keyPrefix}-u${cursor}`}>{match[0]}</Text>)
      }
    }
    lastIndex = pattern.lastIndex
    cursor += 1
  }
  if (lastIndex < text.length) nodes.push(<Text key={`${keyPrefix}-e${cursor}`}>{text.slice(lastIndex)}</Text>)
  return nodes
}

/** 答案正文组件属性 */
export interface AnswerContentProps {
  /** 条目 answer 原文 */
  answer: string
  /** 通用内容块；存在时按块类型分发渲染，缺失时按扁平 answer 渲染（旧数据兼容） */
  blocks?: ContentBlock[]
  /** 构建期 Mermaid 图表产物；缺失时 mermaid 块按源码展示 */
  diagrams?: MermaidDiagram[]
  /** 构建期代码高亮产物；缺失时代码块按源码展示 */
  highlightedBlocks?: HighlightedBlock[]
}

/**
 * 代码块渲染：优先用端上运行时高亮，保证所有代码块走同一条路径、不受数据集同步影响。
 * 构建期产物仅在端上高亮失败时作为兜底（兼容旧版本），二者都失败才降级为原文。
 * 用 useMemo 缓存 token，避免长代码在父组件重渲染时反复高亮。
 */
function CodePiece({ piece, highlighted }: { piece: AnswerPiece; highlighted?: HighlightedBlock }): ReactNode {
  const runtimeTokens = useMemo(() => highlightCode(piece.text, piece.lang ?? ''), [piece.text, piece.lang])
  const artifactValid =
    highlighted?.rendererVersion === HIGHLIGHT_RENDERER_VERSION && !!highlighted.tokens?.length
  const tokens = runtimeTokens ?? (artifactValid ? highlighted?.tokens : null)

  return (
    <View className={styles.codeBlock}>
      <Text className={styles.codeLang}>{piece.lang || 'text'}</Text>
      <ScrollView className={styles.codeScroller} scrollX showScrollbar={false}>
        <View className={styles.codeInner}>
          {tokens && tokens.length ? (
            // 每个 token 用原生 Text 渲染，white-space:pre 保留缩进、空格与换行。
            <View className={styles.tokensCode}>
              {tokens.map((token, tokenIndex) => (
                <Text key={tokenIndex} className={styles.codeToken} style={{ color: token.color }}>
                  {token.text}
                </Text>
              ))}
            </View>
          ) : (
            <Text className={styles.codeText}>{piece.text}</Text>
          )}
        </View>
      </ScrollView>
    </View>
  )
}

/** 片段渲染所需的产物索引与稳定 key 前缀 */
interface AnswerPiecesProps {
  pieces: AnswerPiece[]
  diagramMap: Map<number, MermaidDiagram>
  highlightMap: Map<number, HighlightedBlock>
  keyPrefix: string
}

/** 按片段类型渲染一组解析后的正文片段；具体样式与 answer 扁平渲染完全共用 */
function AnswerPieces({ pieces, diagramMap, highlightMap, keyPrefix }: AnswerPiecesProps): ReactNode {
  return (
    <>
      {pieces.map((piece, index) => {
        const key = `${keyPrefix}-${piece.kind}-${index}`
        switch (piece.kind) {
          case 'heading': {
            const headingClass = (piece.level ?? 2) <= 2 ? styles.heading : styles.subHeading
            return <Text key={key} className={headingClass}>{renderInline(piece.text, key)}</Text>
          }
          case 'divider':
            return <View key={key} className={styles.divider} />
          case 'quote':
            // 引用块按行渲染：每行独立 Text 保留换行，行内仍支持粗体/代码/链接。
            return (
              <View key={key} className={styles.quote}>
                {piece.text.split('\n').map((line, lineIndex) => (
                  <Text key={`${key}-q${lineIndex}`} className={styles.quoteLine}>
                    {renderInline(line, `${key}-q${lineIndex}`)}
                  </Text>
                ))}
              </View>
            )
          case 'bullet':
            return (
              <View key={key} className={styles.listRow}>
                <Text className={styles.bullet}>•</Text>
                <Text className={styles.listText}>{renderInline(piece.text, key)}</Text>
              </View>
            )
          case 'ordered':
            return (
              <View key={key} className={styles.listRow}>
                <Text className={styles.bullet}>{piece.orderNumber ?? index + 1}.</Text>
                <Text className={styles.listText}>{renderInline(piece.text, key)}</Text>
              </View>
            )
          case 'code':
            return <CodePiece key={key} piece={piece} highlighted={highlightMap.get(piece.codeIndex ?? -1)} />
          case 'mermaid': {
            const diagram = diagramMap.get(piece.diagramIndex ?? -1)
            return diagram ? (
              <MermaidBlock key={key} diagram={diagram} source={piece.text} />
            ) : (
              <CodePiece key={key} piece={piece} />
            )
          }
          case 'table': {
            // 三列及以上在窄屏必然横向溢出：明确提示可滑动，避免用户以为内容被截断
            const headers = piece.headers || []
            const wide = headers.length >= 3
            return (
              <View key={key} className={styles.tableBlock}>
                <ScrollView className={styles.tableWrap} scrollX showScrollbar={false}>
                  <View className={styles.table}>
                    <View className={styles.tableRowHead}>
                      {headers.map((header, headerIndex) => (
                        <Text key={`${key}-h${headerIndex}`} className={styles.tableHeadCell}>
                          {renderInline(header, `${key}-h${headerIndex}`, true)}
                        </Text>
                      ))}
                    </View>
                    {(piece.rows || []).map((row, rowIndex) => (
                      <View key={`${key}-r${rowIndex}`} className={styles.tableRow}>
                        {row.map((cell, cellIndex) => (
                          <Text key={`${key}-r${rowIndex}-c${cellIndex}`} className={styles.tableCell}>
                            {renderInline(cell, `${key}-r${rowIndex}-c${cellIndex}`)}
                          </Text>
                        ))}
                      </View>
                    ))}
                  </View>
                </ScrollView>
                {wide ? (
                  <View className={styles.tableHint}>
                    <ThemeIcon name='arrowleft' state='inactive' size='sm' />
                    <Text>表格可左右滑动查看完整内容</Text>
                    <ThemeIcon name='arrowright' state='inactive' size='sm' />
                  </View>
                ) : null}
              </View>
            )
          }
          case 'image':
            return piece.src ? (
              <View key={key} className={styles.imageBlock}>
                <Image className={styles.image} src={piece.src} mode='widthFix' />
                {piece.alt ? <Text className={styles.imageCaption}>{piece.alt}</Text> : null}
              </View>
            ) : (
              <View key={key} className={styles.paragraph}>{piece.text}</View>
            )
          default:
            return <View key={key} className={styles.paragraph}>{renderInline(piece.text, key)}</View>
        }
      })}
    </>
  )
}

/**
 * 追问块：默认收起的解释性补充，展开后复用同一套受限 Markdown 渲染。
 * 未知 type 不进入此组件，按正文平铺，保证新增块类型不会丢内容。
 */
function FollowupBlock({
  block,
  pieces,
  diagramMap,
  highlightMap
}: {
  block: ContentBlock
  pieces: AnswerPiece[]
  diagramMap: Map<number, MermaidDiagram>
  highlightMap: Map<number, HighlightedBlock>
}): ReactNode {
  const [expanded, setExpanded] = useState(false)
  const rawTitle = block.meta?.title
  const title = typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle : '追问'
  return (
    <View className={styles.followup}>
      <View className={styles.followupHeader} onClick={() => setExpanded(!expanded)}>
        <Text className={styles.followupIcon}>{expanded ? '▾' : '▸'}</Text>
        <Text className={styles.followupTitle}>{title}</Text>
        <Text className={styles.followupHint}>{expanded ? '收起' : '展开'}</Text>
      </View>
      {expanded ? (
        <View className={styles.followupBody}>
          <AnswerPieces
            pieces={pieces}
            diagramMap={diagramMap}
            highlightMap={highlightMap}
            keyPrefix={`followup-${block.id}`}
          />
        </View>
      ) : null}
    </View>
  )
}

/**
 * 答案正文入口：按块类型分发渲染。
 *
 * 有 blocks 时逐块解析，用块记录的围栏偏移命中构建期按全局序号生成的产物；
 * 无 blocks 时保持原有扁平 answer 渲染路径，旧目录、旧包与本地种子行为不变。
 */
export default function AnswerContent({ answer, blocks, diagrams, highlightedBlocks }: AnswerContentProps) {
  // 图表与高亮产物按 index 建索引，渲染时不再线性查找。
  const diagramMap = useMemo(
    () => new Map<number, MermaidDiagram>((diagrams ?? []).map((item) => [item.index, item])),
    [diagrams]
  )
  // 重复 index 保留首个，与 normalizeDiagrams / normalizeHighlightedBlocks 的闸门口径一致；
  // 直接 new Map(array) 会保留末个，合并数据包出现重复 index 时导致同一块命中错误产物。
  const highlightMap = useMemo(() => {
    const map = new Map<number, HighlightedBlock>()
    for (const item of highlightedBlocks ?? []) {
      if (!map.has(item.index)) map.set(item.index, item)
    }
    return map
  }, [highlightedBlocks])
  // 两条路径都用 useMemo 无条件求值，避免 Hooks 规则违规。
  const flatPieces = useMemo(() => (blocks?.length ? [] : parseAnswer(answer)), [answer, blocks])
  const blockPieces = useMemo(
    () => (blocks ?? []).map((block) => parseAnswer(block.body, block.codeStartIndex, block.diagramStartIndex)),
    [blocks]
  )

  if (blocks?.length) {
    return (
      <View className={styles.content}>
        {blocks.map((block, index) => {
          const pieces = blockPieces[index] ?? []
          if (block.type === 'followup') {
            return (
              <FollowupBlock
                key={block.id || `followup-${index}`}
                block={block}
                pieces={pieces}
                diagramMap={diagramMap}
                highlightMap={highlightMap}
              />
            )
          }
          // body 与未登记类型统一按原文平铺：新增内容类型即使端上尚未注册也不会丢内容。
          return (
            <AnswerPieces
              key={block.id || `block-${index}`}
              pieces={pieces}
              diagramMap={diagramMap}
              highlightMap={highlightMap}
              keyPrefix={`block-${index}`}
            />
          )
        })}
      </View>
    )
  }
  return (
    <View className={styles.content}>
      <AnswerPieces pieces={flatPieces} diagramMap={diagramMap} highlightMap={highlightMap} keyPrefix='flat' />
    </View>
  )
}
