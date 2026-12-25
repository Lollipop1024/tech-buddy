/**
 * 题目反馈弹窗：从知识点详情页直接提交针对单道题的问题反馈。
 *
 * 与「帮助与反馈」页的区别：本弹窗自动带上 entryId / entryTitle，开发者无需用户
 * 复述题目上下文；截图先上传到微信云存储拿到 fileID，再随反馈记录一起落库。
 * 上传失败只影响截图，文本反馈仍可提交；提交成功后展示开发者获知渠道说明。
 */
import { Image, Input, Text, Textarea, View } from '@tarojs/components'
import { useState } from 'react'
import ThemeIcon from '@/components/design/ThemeIcon'
import { goHelp } from '@/router'
import {
  FEEDBACK_MAX_CONTACT,
  FEEDBACK_MAX_IMAGES,
  FEEDBACK_MIN_DESCRIPTION,
  chooseFeedbackImages,
  submitFeedback,
  uploadFeedbackImage,
  validateFeedback
} from '@/services/feedback'
import styles from './EntryFeedbackDialog.module.scss'

/** 题目反馈弹窗属性 */
interface EntryFeedbackDialogProps {
  /** 当前知识点 ID，作为反馈的关联题目 */
  entryId: string
  /** 当前知识点标题快照，提交时一并写入云端 */
  entryTitle: string
  /** 关闭弹窗：取消与完成共用 */
  onClose: () => void
}

/**
 * 渲染题目反馈弹窗。
 * @param props.entryId - 关联题目 ID，来自详情页路由参数对应的条目
 * @param props.entryTitle - 题目标题快照，展示并写入反馈记录
 * @param props.onClose - 遮罩点击 / 取消 / 完成后调用
 */
export default function EntryFeedbackDialog({
  entryId,
  entryTitle,
  onClose
}: EntryFeedbackDialogProps) {
  const [description, setDescription] = useState('')
  const [contact, setContact] = useState('')
  /** 本地临时路径，仅用于预览；上传成功后 fileIds 才有对应云端地址 */
  const [previews, setPreviews] = useState<string[]>([])
  const [fileIds, setFileIds] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  /** 选择截图：逐张上传， successes 与预览一一对应，失败的不写入提交列表 */
  const handleChoose = async (): Promise<void> => {
    if (uploading || previews.length >= FEEDBACK_MAX_IMAGES) return
    setError('')
    const paths = await chooseFeedbackImages(FEEDBACK_MAX_IMAGES - previews.length)
    if (!paths.length) return
    setUploading(true)
    const addedPaths: string[] = []
    const addedIds: string[] = []
    for (const path of paths) {
      try {
        addedIds.push(await uploadFeedbackImage(path))
        addedPaths.push(path)
      } catch (uploadError) {
        // 单张失败不影响其它截图；明确提示用户，避免以为截图已提交
        console.warn('[entry-feedback] 截图上传失败', uploadError)
      }
    }
    if (addedIds.length !== paths.length) setError('部分截图上传失败，已保留上传成功的截图')
    setPreviews((current) => [...current, ...addedPaths].slice(0, FEEDBACK_MAX_IMAGES))
    setFileIds((current) => [...current, ...addedIds].slice(0, FEEDBACK_MAX_IMAGES))
    setUploading(false)
  }

  /** 移除截图：预览与 fileID 按下标同步删除，保证提交顺序一致 */
  const handleRemove = (index: number): void => {
    setPreviews((current) => current.filter((_, position) => position !== index))
    setFileIds((current) => current.filter((_, position) => position !== index))
    setError('')
  }

  /** 提交反馈：分类固定为内容问题，题目上下文由 props 自动携带 */
  const handleSubmit = async (): Promise<void> => {
    if (submitting || uploading) return
    setError('')
    const payload = {
      category: 'content' as const,
      description,
      contact,
      entryId,
      entryTitle,
      images: fileIds
    }
    const invalid = validateFeedback(payload)
    if (invalid) {
      setError(invalid)
      return
    }
    setSubmitting(true)
    try {
      await submitFeedback(payload)
      setDone(true)
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : '提交失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <View className={styles.mask} onClick={onClose}>
      <View className={styles.dialog} onClick={(event) => event.stopPropagation()}>
        {done ? (
          <View className={styles.success}>
            <View className={styles.successIcon}>
              <ThemeIcon name='circlehelp' state='active' size='lg' />
            </View>
            <Text className={styles.successTitle}>反馈已提交</Text>
            <Text className={styles.successBody}>
              开发者会在管理台「反馈管理」中查看题目关联、描述与截图，并在处理后更新状态。
            </Text>
            <Text className={styles.successBody}>
              可到「帮助与反馈 → 反馈历史」同步查看处理记录。
            </Text>
            <View className={styles.primary} onClick={() => { onClose(); goHelp() }}>查看反馈历史</View>
            <View className={styles.secondary} onClick={onClose}>完成</View>
          </View>
        ) : (
          <>
            <Text className={styles.eyebrow}>反馈这道题</Text>
            <Text className={styles.title}>{entryTitle}</Text>
            <Text className={styles.hint}>问题会连同题目标题一起提交，便于开发者定位</Text>

            <Text className={styles.fieldLabel}>问题描述（必填）</Text>
            <Textarea
              className={styles.textarea}
              value={description}
              placeholder={`例如：答案解析与题目不符、代码缩进错乱（至少 ${FEEDBACK_MIN_DESCRIPTION} 字）`}
              maxlength={500}
              onInput={(event) => setDescription(event.detail.value)}
            />

            <Text className={styles.fieldLabel}>问题截图（选填，最多 {FEEDBACK_MAX_IMAGES} 张）</Text>
            <View className={styles.images}>
              {previews.map((path, index) => (
                <View key={`${path}-${index}`} className={styles.imageBox}>
                  <Image className={styles.image} src={path} mode='aspectFill' />
                  <View className={styles.imageRemove} onClick={() => handleRemove(index)}>
                    <ThemeIcon name='x' state='inactive' size='sm' />
                  </View>
                </View>
              ))}
              {previews.length < FEEDBACK_MAX_IMAGES ? (
                <View className={styles.imageAdd} onClick={() => void handleChoose()}>
                  <ThemeIcon name='plus' state='active' size='md' className={styles.imageAddIcon} />
                  <Text className={styles.imageAddText}>{uploading ? '上传中' : '添加截图'}</Text>
                </View>
              ) : null}
            </View>

            <Text className={styles.fieldLabel}>联系方式（选填）</Text>
            <Input
              className={styles.input}
              value={contact}
              placeholder={`便于回复处理结果，不超过 ${FEEDBACK_MAX_CONTACT} 个字符`}
              maxlength={FEEDBACK_MAX_CONTACT}
              onInput={(event) => setContact(event.detail.value)}
            />

            {error ? <Text className={styles.error}>{error}</Text> : null}

            <View className={styles.primary} onClick={() => void handleSubmit()}>
              {submitting ? '提交中…' : '提交反馈'}
            </View>
            <View className={styles.secondary} onClick={onClose}>取消</View>

            <Text className={styles.privacy}>截图与联系方式仅用于定位和处理反馈，不会公开展示。</Text>
          </>
        )}
      </View>
    </View>
  )
}
