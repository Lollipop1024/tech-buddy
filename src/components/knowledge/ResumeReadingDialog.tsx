import { Text, View } from '@tarojs/components'
import styles from './ResumeReadingDialog.module.scss'

interface ResumeReadingDialogProps {
  /** 当前阅读记录的条目标题 */
  title: string
  /** 章节标题快照 */
  sectionTitle: string
  /** 章节内位置描述，如「第 3 / 12 篇」 */
  positionLabel: string
  /** 继续上次阅读：按记录的滚动位置打开 */
  onContinue: () => void
  /** 从头开始：清除该记录后从顶部打开同一条目 */
  onRestart: () => void
  /** 暂不提示：仅对本次应用运行生效 */
  onDismiss: () => void
}

/**
 * 冷启动恢复提示弹窗。
 * 三个操作互斥：继续保留记录、从头开始清除记录、暂不提示只关闭弹窗。
 * 遮罩点击视为暂不提示；弹窗内部阻止冒泡，避免误关。
 */
export default function ResumeReadingDialog({
  title,
  sectionTitle,
  positionLabel,
  onContinue,
  onRestart,
  onDismiss
}: ResumeReadingDialogProps) {
  return (
    <View className={styles.mask} onClick={onDismiss}>
      <View className={styles.dialog} onClick={(event) => event.stopPropagation()}>
        <Text className={styles.eyebrow}>上次读到这里</Text>
        <Text className={styles.title}>{title}</Text>
        <Text className={styles.meta}>
          {sectionTitle || '章节'} · {positionLabel}
        </Text>
        <View className={styles.actions}>
          <Text className={styles.primary} onClick={onContinue}>继续上次阅读</Text>
          <Text className={styles.secondary} onClick={onRestart}>从头开始</Text>
        </View>
        <Text className={styles.dismiss} onClick={onDismiss}>暂不提示</Text>
      </View>
    </View>
  )
}
