/**
 * ContentBlockView —— 富内容块渲染组件族（docs/data-model.md §3 内容层）
 *
 * 把 Bundled 的 ContentBlock[] 按 kind 分发渲染：
 * - text：段落 / 引用，支持行内 **粗体** 与 `行内代码`；引用块按 quote 样式呈现；
 * - code：代码块，横滚 + 语言标签 + 复制 + 轻量语法高亮（不折行，逐字保真）；
 * - table：表格，超宽横滚，按对齐方式渲染表头/单元格；
 * - image：媒体，按 DPR 选变体（useMedia），widthFix 自适应；
 * - chart / math / footnote / unknown：降级为纯文本 / 占位。
 *
 * 组件只负责「数据 → UI」，不参与版式编排（版式由真题详情 / 今日精读页面决定）。
 * 行内富文本解析、代码高亮均为无状态纯函数，便于测试与复用。
 */
import { View, Text, ScrollView, Image } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useState, useEffect, useMemo, type ReactNode } from 'react'
import type { ContentBlock } from '@/types'
import { useMedia } from '@/hooks/useAppData'
import { tokenizeCode, type TokenType } from './highlight'
import styles from './content-block.module.scss'

/** 不同 token 类型对应的着色类 */
const TOK_CLASS: Record<TokenType, string> = {
  keyword: styles.tokKeyword,
  string: styles.tokString,
  comment: styles.tokComment,
  number: styles.tokNumber,
  punct: styles.tokPunct,
  plain: styles.tokPlain
}

/**
 * 行内富文本：解析 **粗体** 与 `行内代码`，其余原文。
 * @param text - 单行文本
 * @param keyPrefix - 生成子节点 key 的前缀，避免同块内 key 冲突
 * @returns Text 节点数组（含嵌套粗体 / 行内代码）
 */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`)/g
  let last = 0
  let match: RegExpExecArray | null
  let i = 0
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) nodes.push(<Text key={`${keyPrefix}-t${i}`}>{text.slice(last, match.index)}</Text>)
    if (match[2] !== undefined) {
      nodes.push(<Text key={`${keyPrefix}-b${i}`} className={styles.bold}>{match[2]}</Text>)
    } else if (match[3] !== undefined) {
      nodes.push(<Text key={`${keyPrefix}-c${i}`} className={styles.inlineCode}>{match[3]}</Text>)
    }
    last = re.lastIndex
    i += 1
  }
  if (last < text.length) nodes.push(<Text key={`${keyPrefix}-e${i}`}>{text.slice(last)}</Text>)
  return nodes
}

function TextBlockView({ block }: { block: Extract<ContentBlock, { kind: 'text' }> }) {
  const paras = block.text.split('\n').filter((line) => line.trim() !== '')
  return (
    <View className={styles.textBlock}>
      {paras.map((p, i) => (
        <View key={i} className={block.quote ? styles.quote : styles.para}>
          <Text>{renderInline(p, `l${i}`)}</Text>
        </View>
      ))}
    </View>
  )
}

function CodeBlockView({ block }: { block: Extract<ContentBlock, { kind: 'code' }> }) {
  const [copied, setCopied] = useState(false)
  // 轻量高亮：按语言切分 token，逐字保真
  const tokens = useMemo(() => tokenizeCode(block.code, block.lang), [block.code, block.lang])
  const onCopy = () => {
    Taro.setClipboardData({ data: block.code })
      .then(() => {
        Taro.showToast({ title: '已复制', icon: 'none' })
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      })
      .catch(() => Taro.showToast({ title: '复制失败', icon: 'none' }))
  }
  return (
    <View className={styles.codeBlock}>
      <View className={styles.codeHeader}>
        <Text className={styles.codeLang}>{block.lang || 'code'}</Text>
        <View className={styles.copyBtn} onClick={onCopy}>
          <Text className={styles.copyText}>{copied ? '已复制' : '复制'}</Text>
        </View>
      </View>
      <ScrollView className={styles.codeScroll} scrollX>
        <View className={styles.codeText}>
          {tokens.map((t, i) => (
            <Text key={i} className={TOK_CLASS[t.type]}>{t.text}</Text>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}

function TableBlockView({ block }: { block: Extract<ContentBlock, { kind: 'table' }> }) {
  // 按列对齐方式渲染单元格（未声明则左对齐），还原原始文档的列对齐语义
  const alignOf = (ci: number): 'left' | 'center' | 'right' => {
    const a = block.align[ci]
    return a === 'center' || a === 'right' ? a : 'left'
  }
  return (
    <ScrollView className={styles.tableScroll} scrollX>
      <View className={styles.table}>
        {block.rows.map((row, ri) => (
          <View key={ri} className={ri === 0 && block.hasHeader ? styles.trHead : styles.tr}>
            {row.map((cell, ci) => (
              <View key={ci} className={styles.td}>
                <Text className={styles.cell} style={{ textAlign: alignOf(ci) }}>{cell}</Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  )
}

/** 设备像素比：用于选择 2x / 3x 媒体变体 */
function useDevicePixelRatio(): number {
  const [dpr, setDpr] = useState(1)
  useEffect(() => {
    try {
      const info = Taro.getWindowInfo()
      if (info && info.pixelRatio) setDpr(info.pixelRatio)
    } catch {
      /* 老版本 API 不可用：保持 1x，回退原始资产 */
    }
  }, [])
  return dpr
}

function ImageBlockView({ block, mediaBase }: { block: Extract<ContentBlock, { kind: 'image' }>; mediaBase?: string }) {
  const { resolve } = useMedia()
  const dpr = useDevicePixelRatio()
  // 高 DPR 设备优先取对应变体，缺失时回退原始资产（variants 为空时 resolve 自动回退）
  const variant: '2x' | '3x' | undefined = dpr >= 3 ? '3x' : dpr >= 2 ? '2x' : undefined
  const resolved = resolve(block.assetId, variant)
  const src = resolved || (mediaBase ? `${mediaBase}${block.assetId}` : block.assetId)
  return (
    <View className={styles.imageBlock}>
      <Image className={styles.image} src={src} mode="widthFix" />
      {block.caption ? <Text className={styles.caption}>{block.caption}</Text> : null}
    </View>
  )
}

function ChartBlockView({ block }: { block: Extract<ContentBlock, { kind: 'chart' }> }) {
  return (
    <View className={styles.chartBlock}>
      <Text className={styles.chartText}>图表（{block.syntax}）待离线预渲染</Text>
    </View>
  )
}

function FallbackBlockView({ block }: { block: Extract<ContentBlock, { kind: 'math' | 'footnote' | 'unknown' }> }) {
  return (
    <View className={styles.textBlock}>
      <Text className={styles.para}>{block.raw}</Text>
    </View>
  )
}

/** 组件属性 */
export interface ContentBlockViewProps {
  /** 富内容块数组（来自 BankUnit.blocks） */
  blocks: ContentBlock[]
  /** 媒体基路径，image 块拼接 assetId 用（useMedia 不可用时兜底）；缺省直接用 assetId */
  mediaBase?: string
}

/**
 * 富内容块渲染入口：按 kind 分发到具体块组件。
 * @param props - { blocks, mediaBase }
 * @returns 块视图的纵向堆叠容器
 */
export function ContentBlockView({ blocks, mediaBase }: ContentBlockViewProps) {
  return (
    <View className={styles.container}>
      {blocks.map((b) => {
        switch (b.kind) {
          case 'text':
            return <TextBlockView key={b.blockId} block={b} />
          case 'code':
            return <CodeBlockView key={b.blockId} block={b} />
          case 'table':
            return <TableBlockView key={b.blockId} block={b} />
          case 'image':
            return <ImageBlockView key={b.blockId} block={b} mediaBase={mediaBase} />
          case 'chart':
            return <ChartBlockView key={b.blockId} block={b} />
          default:
            return <FallbackBlockView key={b.blockId} block={b} />
        }
      })}
    </View>
  )
}
