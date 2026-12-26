import { Button, Image, Input, Text, Textarea, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useEffect, useState } from 'react'
import AppShell from '@/components/layout/AppShell'
import ThemeIcon from '@/components/design/ThemeIcon'
import { HELP_CATEGORIES } from '@/mock/help-data'
import {
  clearFeedback,
  FEEDBACK_CATEGORIES,
  FEEDBACK_MAX_CONTACT,
  FEEDBACK_MIN_DESCRIPTION,
  getFeedbackFieldErrors,
  loadFeedback,
  refreshFeedback,
  resolveFeedbackImageUrls,
  submitFeedback,
  validateFeedback
} from '@/services/feedback'
import type { FeedbackCategoryName, FeedbackFieldErrors, FeedbackItem, FeedbackStatus } from '@/services/feedback'
import styles from './index.module.scss'

/** 反馈状态展示文案 */
const STATUS_LABELS: Record<FeedbackStatus, string> = {
  pending: '待处理',
  processing: '处理中',
  resolved: '已处理'
}

/** 开源署名文案：与 NOTICE 及 README「许可证与署名要求」的推荐格式保持一致 */
const ATTRIBUTION_LINES = [
  '本项目基于 Tech Buddy（https://github.com/Lollipop1024/tech-buddy）',
  '原作者：Lollipop（@Lollipop1024），采用 MIT License'
]

/**
 * 帮助与反馈页：常见问题（可折叠）+ 反馈提交表单 + 本机反馈历史 + 关于与署名。
 *
 * 提交流程：前端先做同口径校验，再经云函数落库；云端不可用时本机暂存兜底，
 * 历史页始终可见；回到页面时从云端刷新状态与处理记录。
 */
export default function Help() {
  const [expanded, setExpanded] = useState<string | null>(HELP_CATEGORIES[0]?.name ?? null)
  const [category, setCategory] = useState<FeedbackCategoryName | ''>('')
  const [description, setDescription] = useState('')
  const [contact, setContact] = useState('')
  const [error, setError] = useState('')
  /** 字段级错误：在对应输入项下方就地展示，避免用户只看到底部一条总提示 */
  const [fieldErrors, setFieldErrors] = useState<FeedbackFieldErrors>({})
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [history, setHistory] = useState<FeedbackItem[]>(() => loadFeedback())
  /** 反馈截图临时 URL：历史列表变化后批量解析，失败项不渲染 */
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({})

  // 进入页面即同步云端：修复「提交后历史不显示」的另一半原因——此前只有手动点同步才拉云端，
  // 从题目反馈弹窗跳进来时仅能读到本机镜像，镜像损坏或跨设备时历史为空。
  // refreshFeedback 在云端不可用时会回退到本机镜像，不会让页面变空。
  useEffect(() => {
    void refreshFeedback().then(setHistory)
  }, [])

  useEffect(() => {
    void resolveFeedbackImageUrls(history.flatMap((item) => item.images ?? [])).then(setImageUrls)
  }, [history])

  const toggleCategory = (name: string): void => {
    setExpanded((current) => (current === name ? null : name))
  }

  /** 把时间戳格式化为「YYYY-MM-DD HH:mm」本地时间 */
  const formatTime = (timestamp: number): string => {
    const date = new Date(timestamp)
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
  }

  const categoryLabel = (name: string): string =>
    FEEDBACK_CATEGORIES.find((item) => item.name === name)?.label ?? name

  /** 用户重新输入/选择时立即清除该字段错误，避免红字滞后于修正动作 */
  const clearFieldError = (field: keyof FeedbackFieldErrors): void => {
    setFieldErrors((current) => ({ ...current, [field]: undefined }))
  }

  /** 失焦时只校验当前字段，按字段告知问题而不是等提交后一次性报错 */
  const validateFieldOnBlur = (field: keyof FeedbackFieldErrors): void => {
    const errors = getFeedbackFieldErrors({ category: category as FeedbackCategoryName, description, contact })
    setFieldErrors((current) => ({ ...current, [field]: errors[field] }))
  }

  /** 表单顶部摘要使用的错误列表；提交失败等非字段错误不混入其中 */
  const fieldErrorList = Object.values(fieldErrors).filter((value): value is string => Boolean(value))

  /** 提交反馈：校验 → 云端落库（失败本机暂存）→ 刷新历史与状态 */
  const handleSubmit = async (): Promise<void> => {
    if (submitting) return
    setError('')
    const nextFieldErrors = getFeedbackFieldErrors({ category: category as FeedbackCategoryName, description, contact })
    setFieldErrors(nextFieldErrors)
    if (Object.values(nextFieldErrors).some(Boolean)) {
      setSubmitted(false)
      return
    }
    // 字段校验通过后再走服务层总校验，覆盖截图数量等非表单可见字段
    const invalid = validateFeedback({ category: category as FeedbackCategoryName, description, contact })
    if (invalid) {
      setSubmitted(false)
      setError(invalid)
      return
    }
    setSubmitting(true)
    try {
      const item = await submitFeedback({
        category: category as FeedbackCategoryName,
        description,
        contact
      })
      // 提交后立即刷新历史：云端成功时同步状态，失败时本机镜像已含该条
      const next = await refreshFeedback()
      setHistory(next.some((record) => record.id === item.id) ? next : [item, ...next])
      setSubmitted(true)
      setFieldErrors({})
      setDescription('')
      setContact('')
      Taro.showToast({ title: '提交成功，已进入待处理', icon: 'success' })
    } catch (submitError) {
      setSubmitted(false)
      setError(submitError instanceof Error ? submitError.message : '提交失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  /** 从云端刷新本机反馈状态与处理记录 */
  const handleRefresh = async (): Promise<void> => {
    const next = await refreshFeedback()
    setHistory(next)
    Taro.showToast({ title: '已同步最新状态', icon: 'none' })
  }

  const handleClearHistory = (): void => {
    Taro.showModal({
      title: '清空反馈历史',
      content: '将删除本机保存的反馈镜像（云端记录需由管理员处理）。此操作不可恢复。',
      confirmText: '清空',
      confirmColor: '#EF4444',
      success: (result) => {
        if (result.confirm) {
          clearFeedback()
          setHistory([])
          Taro.showToast({ title: '已清空反馈历史', icon: 'none' })
        }
      }
    })
  }

  return (
    <AppShell active='mine'>
      <View className={styles.header}>
        <View className={styles.headerLeft}>
          <View className={styles.headerIcon}>
            <ThemeIcon name='circlehelp' state='active' size='md' />
          </View>
          <View className={styles.headerText}>
            <Text className={styles.title}>帮助与反馈</Text>
            <Text className={styles.subtitle}>常见问题解答 · 问题反馈提交与跟踪</Text>
          </View>
        </View>
      </View>

      <View className={styles.section}>
        <View className={styles.sectionHead}>
          <Text className={styles.sectionTitle}>常见问题</Text>
          <Text className={styles.sectionHint}>点击分类展开查看</Text>
        </View>
        <View className={styles.faqList}>
          {HELP_CATEGORIES.map((categoryData) => (
            <View key={categoryData.name} className={styles.faqCard}>
              <View className={styles.faqHead} onClick={() => toggleCategory(categoryData.name)}>
                <ThemeIcon name='circlehelp' state='inactive' size='sm' className={styles.icon} />
                <Text className={styles.faqName}>{categoryData.name}</Text>
                <ThemeIcon
                  className={styles.faqChevron}
                  name={expanded === categoryData.name ? 'chevrondown' : 'chevronright'}
                  state='active'
                  size='sm'
                />
              </View>
              {expanded === categoryData.name ? (
                <View className={styles.faqBody}>
                  {categoryData.questions.map((question, index) => (
                    <View
                      key={question.question}
                      className={index === categoryData.questions.length - 1 ? styles.qA : `${styles.qA} ${styles.qADivided}`}
                    >
                      <Text className={styles.q}>问：{question.question}</Text>
                      <Text className={styles.a}>{question.answer}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ))}
        </View>
      </View>

      <View className={styles.section}>
        <View className={styles.sectionHead}>
          <Text className={styles.sectionTitle}>提交反馈</Text>
          <Text className={styles.sectionHint}>提交后可在下方查看处理状态</Text>
        </View>
        <View className={styles.formCard}>
          {fieldErrorList.length > 0 ? (
            <View className={styles.errorSummary}>请先修正：{fieldErrorList.join('；')}</View>
          ) : null}

          <Text className={styles.fieldLabel}>问题分类</Text>
          <View className={styles.chips}>
            {FEEDBACK_CATEGORIES.map((item) => (
              <View
                key={item.name}
                className={`${styles.chip}${category === item.name ? ` ${styles.chipActive}` : ''}`}
                onClick={() => {
                  setCategory(item.name)
                  clearFieldError('category')
                }}
              >
                <Text>{item.label}</Text>
              </View>
            ))}
          </View>
          {fieldErrors.category ? <Text className={styles.fieldError}>{fieldErrors.category}</Text> : null}

          <Text className={styles.fieldLabel}>问题描述</Text>
          <Textarea
            className={styles.textarea}
            value={description}
            placeholder={`请描述你遇到的问题或建议（至少 ${FEEDBACK_MIN_DESCRIPTION} 个字）`}
            maxlength={500}
            onInput={(event) => {
              setDescription(event.detail.value)
              clearFieldError('description')
            }}
            onBlur={() => validateFieldOnBlur('description')}
          />
          {fieldErrors.description ? <Text className={styles.fieldError}>{fieldErrors.description}</Text> : null}

          <Text className={styles.fieldLabel}>联系方式（选填）</Text>
          <Input
            className={styles.input}
            value={contact}
            placeholder={`便于回复处理结果，不超过 ${FEEDBACK_MAX_CONTACT} 个字符`}
            maxlength={FEEDBACK_MAX_CONTACT}
            onInput={(event) => {
              setContact(event.detail.value)
              clearFieldError('contact')
            }}
            onBlur={() => validateFieldOnBlur('contact')}
          />
          <Text className={styles.privacyNote}>
            联系方式仅用于处理反馈时联系你，仅管理员可见，不会展示给其他用户。
          </Text>
          {fieldErrors.contact ? <Text className={styles.fieldError}>{fieldErrors.contact}</Text> : null}

          <Button
            className={`${styles.submit}${submitting ? ` ${styles.submitDisabled}` : ''}`}
            disabled={submitting}
            loading={submitting}
            onClick={() => void handleSubmit()}
          >
            {submitting ? '提交中…' : '提交反馈'}
          </Button>
          {error ? <Text className={styles.error}>{error}</Text> : null}

          {submitted ? (
            <View className={styles.statusCard}>
              <Text className={styles.statusTitle}>已提交，当前状态：待处理</Text>
              <Text className={styles.statusDesc}>
                开发者会在管理台「反馈管理」查看题目关联、描述与截图；处理后可在下方同步状态
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      <View className={styles.section}>
        <View className={styles.sectionHead}>
          <Text className={styles.sectionTitle}>反馈历史</Text>
          <View className={styles.historyActions}>
            <Text className={styles.sync} onClick={() => void handleRefresh()}>同步状态</Text>
            {history.length > 0 ? (
              <Text className={styles.clear} onClick={handleClearHistory}>清空</Text>
            ) : null}
          </View>
        </View>
        {history.length === 0 ? (
          <Text className={styles.empty}>暂无反馈记录</Text>
        ) : (
          <View className={styles.historyList}>
            {history.map((item) => (
              <View key={item.id} className={styles.historyItem}>
                <View className={styles.historyTop}>
                  <Text className={styles.historyCategory}>{categoryLabel(item.category)}</Text>
                  <Text className={`${styles.historyStatus} ${styles[`status${item.status.charAt(0).toUpperCase()}${item.status.slice(1)}`]}`}>
                    {STATUS_LABELS[item.status]}
                  </Text>
                </View>
                {item.entryTitle ? (
                  <Text className={styles.historyEntry}>关联题目：{item.entryTitle}</Text>
                ) : null}
                <Text className={styles.historyDesc}>{item.description}</Text>
                {item.images.length ? (
                  <View className={styles.historyImages}>
                    {item.images.map((fileId) => {
                      const url = imageUrls[fileId]
                      return url ? (
                        <Image
                          key={fileId}
                          className={styles.historyImage}
                          src={url}
                          mode='aspectFill'
                          onClick={() => void Taro.previewImage({
                            current: url,
                            urls: item.images.map((id) => imageUrls[id]).filter((value): value is string => Boolean(value))
                          })}
                        />
                      ) : null
                    })}
                  </View>
                ) : null}
                {item.note ? <Text className={styles.historyNote}>处理记录：{item.note}</Text> : null}
                {item.contact ? (
                  <Text className={styles.historyContact}>联系方式：{item.contact}</Text>
                ) : null}
                <View className={styles.historyMeta}>
                  <Text className={styles.historyTime}>{formatTime(item.createdAt)}</Text>
                  {item.source === 'local' ? <Text className={styles.localTag}>离线暂存</Text> : null}
                </View>
              </View>
            ))}
          </View>
        )}
      </View>

      {/* 关于与署名：在面向用户可见位置标注原作者与来源，纯文本展示不做外链跳转 */}
      <View className={styles.section}>
        <View className={styles.sectionHead}>
          <Text className={styles.sectionTitle}>关于与署名</Text>
        </View>
        <View className={styles.aboutCard}>
          {ATTRIBUTION_LINES.map((line) => (
            <Text key={line} className={styles.aboutLine}>{line}</Text>
          ))}
        </View>
      </View>
    </AppShell>
  )
}
