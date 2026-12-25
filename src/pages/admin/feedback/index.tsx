import { Image, Text, Textarea, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useCallback, useEffect, useState } from 'react'
import AdminGate from '@/components/AdminGate'
import ThemeIcon from '@/components/design/ThemeIcon'
import { fetchFeedbackList, updateFeedbackStatus } from '@/services/admin.api'
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_STATUSES,
  resolveFeedbackImageUrls
} from '@/services/feedback'
import type { FeedbackItem, FeedbackStatus } from '@/services/feedback'
import { goAdminHome } from '@/router'
import styles from '../admin.module.scss'

/** 反馈状态展示文案与标签类 */
const STATUS_LABELS: Record<FeedbackStatus, string> = {
  pending: '待处理',
  processing: '处理中',
  resolved: '已处理'
}

/** 把时间戳格式化为本地「YYYY-MM-DD HH:mm」 */
function formatTime(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * 管理端反馈管理：查看全部用户反馈、按状态/分类筛选、标记处理状态并记录处理结论。
 * 联系方式仅在此管理员页面展示（云函数侧二次鉴权，普通用户调用会被拒绝）。
 */
function AdminFeedbackContent() {
  const [items, setItems] = useState<FeedbackItem[]>([])
  /** 截图 fileID → 可展示的临时 URL；解析失败时该条降级为占位块 */
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({})
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [statusFilter, setStatusFilter] = useState<FeedbackStatus | ''>('')
  const [categoryFilter, setCategoryFilter] = useState<string>('')
  const [editingId, setEditingId] = useState<string>('')
  /** 当前正在编辑的目标状态：标记按钮决定，与全局筛选无关 */
  const [editingStatus, setEditingStatus] = useState<FeedbackStatus>('pending')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  /**
   * 拉取反馈列表：筛选变化、保存后或轮询时刷新。
   * @param silent - 轮询时为 true，不切换 loading 态、不覆盖已有错误提示，避免列表闪烁
   */
  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const result = await fetchFeedbackList({
        status: statusFilter || undefined,
        category: categoryFilter || undefined
      })
      setItems(result.items)
      setTotal(result.total)
      // 列表里的截图批量换取临时 URL，避免每条反馈各发一次云存储请求
      const fileIds = result.items.flatMap((item) => item.images ?? [])
      setImageUrls(await resolveFeedbackImageUrls(fileIds))
    } catch (error) {
      // 轮询失败静默跳过，用户手动刷新时再给出可理解提示
      if (!silent) setMessage(error instanceof Error ? error.message : '加载反馈失败，请重试')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [statusFilter, categoryFilter])

  useEffect(() => {
    void load()
    // 前台停留时每 30 秒静默刷新，让开发者无需手动点刷新即可发现新反馈。
    const timer = setInterval(() => void load(true), 30000)
    return () => clearInterval(timer)
  }, [load])

  /** 统计各状态数量，用于概览 */
  const statusCounts = FEEDBACK_STATUSES.map((option) => ({
    ...option,
    count: items.filter((item) => item.status === option.name).length
  }))

  /** 点击缩略图全屏预览；解析失败的截图不进入预览列表 */
  const previewImages = (images: string[]): void => {
    const urls = images.map((id) => imageUrls[id]).filter((url): url is string => Boolean(url))
    if (!urls.length) return
    void Taro.previewImage({ current: urls[0] ?? '', urls })
  }

  /**
   * 标记处理状态：携带处理记录写入云端，随后刷新列表。
   * 处理记录会追加到反馈详情，用户端刷新历史即可看到最新状态与结论。
   */
  const handleSave = async (): Promise<void> => {
    if (!editingId || saving) return
    setSaving(true)
    setMessage('')
    try {
      await updateFeedbackStatus(editingId, editingStatus, note)
      setEditingId('')
      setEditingStatus('pending')
      setNote('')
      Taro.showToast({ title: '状态已更新', icon: 'success' })
      await load()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '更新失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <View className={styles.page}>
      <View className={styles.crumb} onClick={goAdminHome}>
        <ThemeIcon name='arrowleft' state='active' size='sm' />
        <Text>返回管理台</Text>
      </View>
      <Text className={styles.title}>反馈管理</Text>
      <Text className={styles.subtitle}>查看用户反馈，标记处理状态并记录处理结论</Text>

      {message ? <Text className={styles.message}>{message}</Text> : null}

      <View className={styles.stats}>
        <View className={styles.stat}>
          <Text className={styles.statValue}>{total}</Text>
          <Text className={styles.statLabel}>全部反馈</Text>
        </View>
        {statusCounts.map((item) => (
          <View key={item.name} className={styles.stat}>
            <Text className={styles.statValue}>{item.count}</Text>
            <Text className={styles.statLabel}>{item.label}</Text>
          </View>
        ))}
      </View>

      <View className={styles.section}>
        <View className={styles.sectionHead}>
          <Text className={styles.sectionTitle}>筛选</Text>
          <View className={styles.button} onClick={() => void load()}>{loading ? '加载中…' : '刷新列表'}</View>
        </View>
        <View className={styles.filterRow}>
          <View className={styles.filterGroup}>
            <Text className={styles.filterLabel}>状态</Text>
            <View className={styles.chips}>
              <View
                className={`${styles.chip}${statusFilter === '' ? ` ${styles.chipActive}` : ''}`}
                onClick={() => setStatusFilter('')}
              >
                <Text>全部</Text>
              </View>
              {FEEDBACK_STATUSES.map((option) => (
                <View
                  key={option.name}
                  className={`${styles.chip}${statusFilter === option.name ? ` ${styles.chipActive}` : ''}`}
                  onClick={() => setStatusFilter(option.name)}
                >
                  <Text>{option.label}</Text>
                </View>
              ))}
            </View>
          </View>
          <View className={styles.filterGroup}>
            <Text className={styles.filterLabel}>分类</Text>
            <View className={styles.chips}>
              <View
                className={`${styles.chip}${categoryFilter === '' ? ` ${styles.chipActive}` : ''}`}
                onClick={() => setCategoryFilter('')}
              >
                <Text>全部</Text>
              </View>
              {FEEDBACK_CATEGORIES.map((option) => (
                <View
                  key={option.name}
                  className={`${styles.chip}${categoryFilter === option.name ? ` ${styles.chipActive}` : ''}`}
                  onClick={() => setCategoryFilter(option.name)}
                >
                  <Text>{option.label}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      </View>

      {items.length === 0 && !loading ? (
        <Text className={styles.empty}>当前筛选条件下没有反馈</Text>
      ) : (
        <View className={styles.feedbackList}>
          {items.map((item) => (
            <View key={item.id} className={styles.feedbackItem}>
              <View className={styles.itemHead}>
                <Text className={styles.itemCategory}>
                  {FEEDBACK_CATEGORIES.find((option) => option.name === item.category)?.label ?? item.category}
                </Text>
                <Text className={styles.itemStatus}>{STATUS_LABELS[item.status]}</Text>
                <Text className={styles.itemTime}>{formatTime(item.createdAt)}</Text>
              </View>
              {item.entryTitle ? (
                <View className={styles.itemEntry}>
                  <Text className={styles.entryLabel}>关联题目</Text>
                  <Text className={styles.entryTitle}>{item.entryTitle}</Text>
                  {item.entryId ? <Text className={styles.entryId}>ID：{item.entryId}</Text> : null}
                </View>
              ) : null}
              <Text className={styles.itemDesc}>{item.description}</Text>
              {item.images.length ? (
                <View className={styles.itemImages}>
                  {item.images.map((fileId, index) => {
                    const url = imageUrls[fileId]
                    return url ? (
                      <Image
                        key={fileId}
                        className={styles.imageThumb}
                        src={url}
                        mode='aspectFill'
                        onClick={() => previewImages(item.images)}
                      />
                    ) : (
                      <View key={fileId} className={styles.imageFallback}>
                        <Text>截图 {index + 1}</Text>
                      </View>
                    )
                  })}
                </View>
              ) : null}
              {item.contact ? <Text className={styles.itemContact}>联系方式：{item.contact}</Text> : null}
              {item.note ? <Text className={styles.itemNote}>处理记录：{item.note}</Text> : null}

              {editingId === item.id ? (
                <View className={styles.noteBlock}>
                  <Text className={styles.filterLabel}>处理记录</Text>
                  <Textarea
                    className={styles.noteInput}
                    value={note}
                    placeholder='记录处理过程与结论，用户端可见'
                    maxlength={200}
                    onInput={(event) => setNote(event.detail.value)}
                  />
                  <View className={styles.buttons}>
                    <View className={styles.button} onClick={() => { setEditingId(''); setNote('') }}>取消</View>
                    <View className={`${styles.button} ${styles.primary}`} onClick={() => void handleSave()}>
                      {saving ? '保存中…' : '保存状态'}
                    </View>
                  </View>
                </View>
              ) : (
                <View className={styles.buttons}>
                  {FEEDBACK_STATUSES.map((option) => (
                    <View
                      key={option.name}
                      className={`${styles.button}${item.status === option.name ? ` ${styles.chipActive}` : ''}`}
                      onClick={() => { setEditingId(item.id); setEditingStatus(option.name); setNote(item.note) }}
                    >
                      标记为{option.label}
                    </View>
                  ))}
                </View>
              )}
            </View>
          ))}
        </View>
      )}
    </View>
  )
}

/** 反馈管理入口：统一经 AdminGate 鉴权 */
export default function AdminFeedback() {
  return <AdminGate><AdminFeedbackContent /></AdminGate>
}
