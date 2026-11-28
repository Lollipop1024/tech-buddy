/**
 * 方向卡片：首页四方向入口，展示章节数、知识点数与阅读进度轨道。
 * 数据来自目录的 directions/sections（数据集 v2 主结构），点击由页面决定筛选目标。
 */
import { Text, View } from '@tarojs/components'
import type { CSSProperties } from 'react'
import ThemeIcon from '@/components/design/ThemeIcon'
import type { DirectionId, DirectionView } from '@/types/knowledge'
import styles from './DirectionCard.module.scss'

/** 方向卡片属性 */
export interface DirectionCardProps {
  /** 方向及其章节/条目汇总 */
  view: DirectionView
  /** 已读条目数，用于进度轨道；默认 0 */
  readCount?: number
  /** 点击卡片时触发，通常跳转到带方向筛选的专题页 */
  onClick?: () => void
  /** 页面传入的布局类名，用于统一控制栅格宽度 */
  className?: string
  /** 进场动画延迟（ms）：列表交错时按索引递增，形成波浪感 */
  motionDelay?: number
}

/**
 * 方向 CSS 变量映射：--dir 主色、--dir-soft 浅底、--dir-soft-border 边框。
 * 变量值来自主题色板（themes.ts 的 --dir-*），组件层只做 id → 变量名的映射，
 * 不复制色值，保证换主题时方向色自动跟着变。
 */
const DIRECTION_VARS: Record<DirectionId, { var: string; soft: string; border: string }> = {
  frontend: { var: '--dir-frontend', soft: '--dir-frontend-soft', border: '--dir-frontend-soft' },
  backend: { var: '--dir-backend', soft: '--dir-backend-soft', border: '--dir-backend-soft' },
  ai: { var: '--dir-ai', soft: '--dir-ai-soft', border: '--dir-ai-soft' },
  scenario: { var: '--dir-scenario', soft: '--dir-scenario-soft', border: '--dir-scenario-soft' }
}

/** 卡片样式：设置方向色变量，供 scss 的 var(--dir,...) 消费 */
function directionStyle(id: DirectionId): CSSProperties {
  const vars = DIRECTION_VARS[id] ?? DIRECTION_VARS.frontend
  const rawStyle: Record<string, string> = {
    '--dir': `var(${vars.var})`,
    '--dir-soft': `var(${vars.soft})`,
    '--dir-soft-border': `var(${vars.border})`
  }
  return rawStyle as CSSProperties
}

/**
 * 渲染单个方向卡片。
 * @param props.view - buildDirectionViews 的输出项
 * @param props.readCount - 当前用户在该方向已读条目数
 * @param props.onClick - 卡片点击回调
 */
export default function DirectionCard({
  view,
  readCount = 0,
  onClick,
  className,
  motionDelay = 0
}: DirectionCardProps) {
  const { direction, sections, entries } = view
  const total = entries.length
  // 分母为 0 时进度按 0 处理，避免出现 NaN% 或满格误导。
  const percent = total > 0 ? Math.min(100, Math.round((readCount / total) * 100)) : 0
  // 区间内延迟 0ms 直接播放动画而非等延迟结束后再开始，保证首卡即时入场。
  const motionStyle = {
    ...directionStyle(direction.id),
    animationDelay: motionDelay > 0 ? `${motionDelay}ms` : undefined
  }

  return (
    <View
      className={`${styles.card} tb-motion-fade-up${className ? ` ${className}` : ''}`}
      style={motionStyle}
      onClick={onClick}
    >
      <View className={styles.head}>
        <View className={styles.iconTile}>
          <ThemeIcon direction={direction.id} size='md' className={styles.icon} />
        </View>
        <View className={styles.body}>
          <Text className={styles.name}>{direction.name}</Text>
          <Text className={styles.summary}>{direction.summary}</Text>
        </View>
        <Text className={styles.count}>{total}</Text>
      </View>
      <View className={styles.track}>
        <View className={styles.fill} style={{ width: `${percent}%` }} />
      </View>
      <View className={styles.footer}>
        <Text>{sections.length} 个章节</Text>
        <Text>已读 {Math.min(readCount, total)}/{total}</Text>
      </View>
    </View>
  )
}
