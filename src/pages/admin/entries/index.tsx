import { Input, Picker, Text, Textarea, View } from '@tarojs/components'
import { useState } from 'react'
import AdminGate from '@/components/AdminGate'
import { useAdminCatalogDraft } from '@/hooks/useAdminCatalogDraft'
import { goAdminHome } from '@/router'
import type { DirectionId, KnowledgeEntry } from '@/types/knowledge'
import styles from '../admin.module.scss'

/** 取当天日期，作为新增条目的默认更新日期 */
function today(): string {
  return new Date().toISOString().slice(0, 10)
}

/** 管理端知识点维护：新增 / 删除条目，并写入方向与章节归属 */
function AdminEntriesContent() {
  const { draft, updateDraft, save, saving, message } = useAdminCatalogDraft()
  const [form, setForm] = useState({
    id: '',
    title: '',
    summary: '',
    answer: '',
    tags: '',
    minutes: '3'
  })
  const [directionId, setDirectionId] = useState<DirectionId | ''>('')
  const [sectionId, setSectionId] = useState('')
  const sections = (draft?.sections ?? []).filter((item) => item.directionId === directionId)
  const selectedSection = sections.find((item) => item.id === sectionId) ?? null

  /** 新增条目：分类 ID 取章节 ID，并同步写入方向/章节标题/备考时长 */
  const handleAdd = () => {
    if (!draft || !form.id || !form.title || !form.answer || !selectedSection) return
    if (draft.entries.some((entry) => entry.id === form.id)) return
    // 序号取本分类内最小可用值：避免与既有条目冲突，也避免复用已删除条目的序号
    // （云端按方向增量发布时，旧方向仍可能残留同序号条目）。
    const used = new Set(
      draft.entries
        .filter((entry) => entry.categoryId === selectedSection.id)
        .map((entry) => entry.order)
    )
    let order = 1
    while (used.has(order)) order += 1
    const entry: KnowledgeEntry = {
      id: form.id,
      categoryId: selectedSection.id,
      title: form.title,
      summary: form.summary,
      answer: form.answer,
      tags: [...new Set(form.tags.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean))],
      order,
      minutes: Math.max(1, Number(form.minutes) || 1),
      updatedAt: today(),
      directionId: selectedSection.directionId,
      sectionId: selectedSection.id,
      sectionTitle: selectedSection.title,
      timeBudget: selectedSection.timeBudget
    }
    updateDraft((current) => ({ ...current, entries: [...current.entries, entry] }))
    setForm({ ...form, id: '', title: '', summary: '', answer: '', tags: '' })
  }

  /** 删除条目不检查引用：收藏/历史按 ID 存储，失效项在页面侧被过滤 */
  const handleRemove = (id: string) => {
    updateDraft((current) => ({
      ...current,
      entries: current.entries.filter((entry) => entry.id !== id)
    }))
  }

  const handleSectionChange = (event: { detail: { value: string | number } }) => {
    const index = Number(event.detail.value)
    setSectionId(sections[index]?.id ?? '')
  }

  return (
    <View className={styles.page}>
      <Text className={styles.crumb} onClick={goAdminHome}>← 返回管理台</Text>
      <Text className={styles.title}>知识点维护</Text>
      <Text className={styles.subtitle}>答案使用受限 Markdown；保存前整包校验</Text>
      {message ? <Text className={styles.message}>{message}</Text> : null}

      <View className={styles.list}>
        {(draft?.entries ?? []).map((entry) => (
          <View key={entry.id} className={styles.row}>
            <View className={styles.rowBody}>
              <Text className={styles.rowTitle}>{entry.title}</Text>
              <Text className={styles.rowMeta}>
                {entry.directionId ?? '未归类'} / {entry.sectionTitle ?? entry.categoryId} · {entry.id} · 序号 {entry.order}
              </Text>
            </View>
            <Text className={styles.remove} onClick={() => handleRemove(entry.id)}>删除</Text>
          </View>
        ))}
      </View>

      <View className={styles.form}>
        <Text className={styles.sectionTitle}>新增知识点</Text>
        <Text className={styles.hint}>先选方向与章节，条目才会出现在首页方向卡片和专题列表中</Text>
        <View className={styles.chips}>
          {(draft?.directions ?? []).map((item) => (
            <View
              key={item.id}
              className={`${styles.chip}${directionId === item.id ? ` ${styles.chipActive}` : ''}`}
              onClick={() => { setDirectionId(item.id); setSectionId('') }}
            >
              <Text>{item.name}</Text>
            </View>
          ))}
        </View>
        <Picker
          className={styles.picker}
          mode='selector'
          range={sections.map((item) => item.title)}
          onChange={handleSectionChange}
        >
          <View>{selectedSection ? selectedSection.title : '请选择章节'}</View>
        </Picker>
        <Input className={styles.input} placeholder='ID' value={form.id} onInput={(e) => setForm({ ...form, id: e.detail.value })} />
        <Input className={styles.input} placeholder='标题' value={form.title} onInput={(e) => setForm({ ...form, title: e.detail.value })} />
        <Input className={styles.input} placeholder='摘要' value={form.summary} onInput={(e) => setForm({ ...form, summary: e.detail.value })} />
        <Input className={styles.input} placeholder='标签（逗号分隔）' value={form.tags} onInput={(e) => setForm({ ...form, tags: e.detail.value })} />
        <Input className={styles.input} placeholder='阅读分钟数' value={form.minutes} onInput={(e) => setForm({ ...form, minutes: e.detail.value })} />
        <Textarea
          className={styles.textarea}
          placeholder={'答案正文，例如：\n## 核心要点\n- 第一条\n- 第二条'}
          value={form.answer}
          onInput={(e) => setForm({ ...form, answer: e.detail.value })}
        />
        <View className={styles.buttons}>
          <View className={styles.button} onClick={handleAdd}>加入草稿</View>
          <View className={`${styles.button} ${styles.primary}`} onClick={() => void save()}>
            {saving ? '发布中…' : '保存并发布'}
          </View>
        </View>
      </View>
    </View>
  )
}

/** 管理端知识点页入口 */
export default function AdminEntries() {
  return <AdminGate><AdminEntriesContent /></AdminGate>
}
