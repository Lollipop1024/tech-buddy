/**
 * Mermaid 图表展示块：消费构建期预渲染的 SVG data URI。
 *
 * 设计约束：
 * - 端上没有 Mermaid 运行时，也不解析 SVG 源码；产物随目录一起缓存，不额外写 storage，
 *   避免同一份 data URI 在内存与本地存储中重复占用。
 * - 首屏不挂载图片节点，延后到下一个宏任务，减少详情页一次 setData 的体积。
 * - 产物版本不符、地址格式异常或图片加载失败时，一律回退成 mermaid 源码代码块。
 */
import { Image, ScrollView, Text, View } from '@tarojs/components'
import { useEffect, useState } from 'react'
import { MERMAID_RENDERER_VERSION } from '@/types/knowledge'
import type { MermaidDiagram } from '@/types/knowledge'
import styles from './MermaidBlock.module.scss'

/** SVG data URI 前缀，与 services/knowledge.ts 的闸门保持一致 */
const SVG_URI_PREFIX = 'data:image/svg+xml;charset=utf-8,'
/**
 * 宽图阈值（逻辑像素）：窄屏按容器等比缩放后文字会小于 8px，
 * 因此超过该宽度的图表默认按原图展示并横向滚动，用户可切换为适配宽度。
 */
const ORIGINAL_MODE_WIDTH_THRESHOLD = 480

/** MermaidBlock 属性 */
export interface MermaidBlockProps {
  /** 构建期产物 */
  diagram: MermaidDiagram
  /** answer 中的 mermaid 源码，加载失败时展示 */
  source: string
}

/** 源码回退区：横向滚动保留原文缩进与换行 */
function SourceCode({ source }: { source: string }) {
  return (
    <ScrollView className={styles.codeScroller} scrollX showScrollbar={false}>
      <View className={styles.codeInner}>
        <Text className={styles.codeLang}>mermaid</Text>
        <Text className={styles.codeText}>{source}</Text>
      </View>
    </ScrollView>
  )
}

/**
 * 按产物展示图表；版本或格式不匹配时不渲染图片。
 * @param props.diagram - 与当前围栏 index 对应的预渲染产物
 * @param props.source - 围栏源码，作为降级内容
 */
export default function MermaidBlock({ diagram, source }: MermaidBlockProps) {
  const isValid =
    diagram.rendererVersion === MERMAID_RENDERER_VERSION &&
    typeof diagram.svg === 'string' &&
    diagram.svg.startsWith(SVG_URI_PREFIX) &&
    diagram.width > 0 &&
    diagram.height > 0

  // 图片节点异步挂载：正文先完成渲染，图表在下一批更新中出现。
  const [isMounted, setIsMounted] = useState(false)
  const [isOriginal, setIsOriginal] = useState(diagram.width > ORIGINAL_MODE_WIDTH_THRESHOLD)
  const [showSource, setShowSource] = useState(false)
  const [hasError, setHasError] = useState(false)

  useEffect(() => {
    if (!isValid) return
    const timer = setTimeout(() => setIsMounted(true), 0)
    return () => clearTimeout(timer)
  }, [isValid])

  if (!isValid || hasError) {
    return (
      <View className={styles.block}>
        <View className={styles.toolbar}>
          <Text className={styles.hint}>架构图 · 预渲染产物不可用，已展示原文</Text>
        </View>
        <SourceCode source={source} />
      </View>
    )
  }

  if (!isMounted) {
    return (
      <View className={styles.placeholder}>
        <Text className={styles.placeholderText}>图表加载中…</Text>
      </View>
    )
  }

  return (
    <View className={styles.block}>
      <View className={styles.toolbar}>
        <Text className={styles.hint}>架构图 · 点击查看源码</Text>
        <Text
          className={styles.action}
          onClick={() => setIsOriginal((current) => !current)}
        >
          {isOriginal ? '适配宽度' : '查看原图'}
        </Text>
      </View>
      {isOriginal ? (
        // 原图模式保留逻辑像素，超宽图表通过 ScrollView 横向浏览，避免缩到看不清。
        <ScrollView className={styles.scroller} scrollX showScrollbar={false}>
          <Image
            className={styles.originalImage}
            style={{ width: `${diagram.width}px`, height: `${diagram.height}px` }}
            src={diagram.svg}
            mode='aspectFit'
            onError={() => setHasError(true)}
          />
        </ScrollView>
      ) : (
        // 默认模式按容器宽度等比缩放，窄屏优先保证整体可见。
        <Image
          className={styles.fitImage}
          src={diagram.svg}
          mode='widthFix'
          onError={() => setHasError(true)}
        />
      )}
      <View className={styles.toggle} onClick={() => setShowSource((current) => !current)}>
        <Text className={styles.toggleText}>{showSource ? '收起源码' : '查看源码'}</Text>
      </View>
      {showSource ? <SourceCode source={source} /> : null}
    </View>
  )
}
