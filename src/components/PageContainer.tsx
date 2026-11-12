import { View } from '@tarojs/components'
import type { PropsWithChildren } from 'react'
import styles from './PageContainer.module.scss'

interface Props {
  className?: string
  /** 是否去除默认底部安全区内边距（如页面自带悬浮操作条时） */
  noSafeBottom?: boolean
}

export default function PageContainer({ children, className, noSafeBottom }: PropsWithChildren<Props>) {
  return (
    <View className={`${styles.page} ${noSafeBottom ? styles.noSafe : ''} ${className ?? ''}`}>
      {children}
    </View>
  )
}
