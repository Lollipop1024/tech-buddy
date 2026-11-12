import { View, Text, Button } from '@tarojs/components'
import type { ReactNode } from 'react'
import styles from './ui.module.scss'

export function Card({ children, onClick, className }: { children: ReactNode; onClick?: () => void; className?: string }) {
  return (
    <View className={`${styles.card} ${onClick ? styles.clickable : ''} ${className ?? ''}`} onClick={onClick}>
      {children}
    </View>
  )
}

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View className={styles.sectionHeader}>
      <Text className={styles.sectionTitle}>{title}</Text>
      {action}
    </View>
  )
}

type TagVariant = 'default' | 'primary' | 'success' | 'warning' | 'danger'
export function Tag({ text, variant = 'default' }: { text: string; variant?: TagVariant }) {
  return <Text className={`${styles.tag} ${styles[`tag_${variant}`]}`}>{text}</Text>
}

export function Skeleton({ width = '100%', height = '32rpx', radius = '12rpx' }: { width?: string; height?: string; radius?: string }) {
  return <View className={styles.skeleton} style={{ width, height, borderRadius: radius }} />
}

export function EmptyState({ icon = '🔍', title, desc, action }: { icon?: string; title: string; desc?: string; action?: ReactNode }) {
  return (
    <View className={styles.centerState}>
      <Text className={styles.stateIcon}>{icon}</Text>
      <Text className={styles.stateTitle}>{title}</Text>
      {desc && <Text className={styles.stateDesc}>{desc}</Text>}
      {action}
    </View>
  )
}

export function ErrorState({ message = '加载失败', onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <View className={styles.centerState}>
      <Text className={styles.stateIcon}>⚠️</Text>
      <Text className={styles.stateTitle}>{message}</Text>
      {onRetry && (
        <Button className={styles.retryBtn} onClick={onRetry}>
          重试
        </Button>
      )}
    </View>
  )
}

export function OfflineBar() {
  return (
    <View className={styles.offlineBar}>
      <Text className={styles.offlineText}>当前离线，内容来自本地缓存</Text>
    </View>
  )
}

export function ProgressBar({ value, showText }: { value: number; showText?: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100
  return (
    <View className={styles.progressTrack}>
      <View className={styles.progressFill} style={{ width: `${pct}%` }} />
      {showText && <Text className={styles.progressText}>{showText}</Text>}
    </View>
  )
}
