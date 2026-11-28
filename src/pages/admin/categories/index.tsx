import { Input, Text, View } from '@tarojs/components'
import { useState } from 'react'
import AdminGate from '@/components/AdminGate'
import { useAdminCatalogDraft } from '@/hooks/useAdminCatalogDraft'
import { goAdminHome } from '@/router'
import type { DirectionId, KnowledgeCategory, KnowledgeSection } from '@/types/knowledge'
import styles from '../admin.module.scss'

/** 管理端专题维护：新增 / 删除专题，并同步维护对应的章节视图 */
function AdminCategoriesContent() {
  const { draft, updateDraft, save, saving, message } = useAdminCatalogDraft()
  const [form, setForm] = useState({ id: '', name: '', summary: '', icon: 'bookopen.svg' })
  const [directionId, setDirectionId] = useState<DirectionId | ''>('')

  /** 新增专题：ID 必须小写短横线且唯一；同时写入 sections，否则新专题不会出现在四方向导航中 */
  const handleAdd = () => {
    if (!draft || !form.id || !form.name || !directionId) return
    if (!/^[a-z0-9-]+$/.test(form.id)) return
    if (draft.categories.some((item) => item.id === form.id)) return
    if (!draft.directions?.some((item) => item.id === directionId)) return
    const nextOrder = Math.max(0, ...draft.categories.map((item) => item.order)) + 1
    const category: KnowledgeCategory = {
      id: form.id,
      name: form.name,
      summary: form.summary,
      order: nextOrder,
      icon: form.icon
    }
    const section: KnowledgeSection = {
      id: form.id,
      directionId,
      title: form.name,
      order: nextOrder
    }
    updateDraft((current) => ({
      ...current,
      categories: [...current.categories, category],
      sections: [...(current.sections ?? []), section]
    }))
    setForm({ id: '', name: '', summary: '', icon: 'bookopen.svg' })
  }

  /** 只在专题下没有条目时允许删除，同时清理同名章节，避免悬空引用 */
  const handleRemove = (id: string) => {
    if (!draft || draft.entries.some((entry) => entry.categoryId === id)) return
    updateDraft((current) => ({
      ...current,
      categories: current.categories.filter((item) => item.id !== id),
      sections: (current.sections ?? []).filter((item) => item.id !== id)
    }))
  }

  return (
    <View className={styles.page}>
      <Text className={styles.crumb} onClick={goAdminHome}>← 返回管理台</Text>
      <Text className={styles.title}>专题维护</Text>
      <Text className={styles.subtitle}>新增或删除专题；保存后整包发布</Text>
      {message ? <Text className={styles.message}>{message}</Text> : null}

      <View className={styles.list}>
        {(draft?.categories ?? []).map((category) => {
          const count = draft?.entries.filter((entry) => entry.categoryId === category.id).length ?? 0
          const sectionDirection = draft?.sections?.find((item) => item.id === category.id)?.directionId
          const directionName = draft?.directions?.find((item) => item.id === sectionDirection)?.name ?? '未归类'
          return (
            <View key={category.id} className={styles.row}>
              <View className={styles.rowBody}>
                <Text className={styles.rowTitle}>{category.name}</Text>
                <Text className={styles.rowMeta}>{directionName} · {category.id} · {count} 条 · 顺序 {category.order}</Text>
              </View>
              {count === 0 ? (
                <Text className={styles.remove} onClick={() => handleRemove(category.id)}>删除</Text>
              ) : null}
            </View>
          )
        })}
      </View>

      <View className={styles.form}>
        <Text className={styles.sectionTitle}>新增专题</Text>
        <Text className={styles.hint}>所属方向决定专题在首页哪个方向卡片下展示</Text>
        <View className={styles.chips}>
          {(draft?.directions ?? []).map((item) => (
            <View
              key={item.id}
              className={`${styles.chip}${directionId === item.id ? ` ${styles.chipActive}` : ''}`}
              onClick={() => setDirectionId(item.id)}
            >
              <Text>{item.name}</Text>
            </View>
          ))}
        </View>
        <Input className={styles.input} placeholder='ID（如 java-basic）' value={form.id} onInput={(e) => setForm({ ...form, id: e.detail.value })} />
        <Input className={styles.input} placeholder='名称' value={form.name} onInput={(e) => setForm({ ...form, name: e.detail.value })} />
        <Input className={styles.input} placeholder='说明' value={form.summary} onInput={(e) => setForm({ ...form, summary: e.detail.value })} />
        <Input className={styles.input} placeholder='图标文件名' value={form.icon} onInput={(e) => setForm({ ...form, icon: e.detail.value })} />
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

/** 管理端专题页入口 */
export default function AdminCategories() {
  return <AdminGate><AdminCategoriesContent /></AdminGate>
}
