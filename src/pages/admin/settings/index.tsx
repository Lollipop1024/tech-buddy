import { Input, Text, Textarea, View } from '@tarojs/components'
import { useEffect, useState } from 'react'
import AdminGate from '@/components/AdminGate'
import { useAdminCatalogDraft } from '@/hooks/useAdminCatalogDraft'
import { goAdminHome } from '@/router'
import styles from '../admin.module.scss'

/** 管理端站点设置：维护知识库标题、介绍与更新日期 */
function AdminSettingsContent() {
  const { draft, updateDraft, save, saving, message } = useAdminCatalogDraft()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [updatedAt, setUpdatedAt] = useState('')

  useEffect(() => {
    if (!draft) return
    setTitle(draft.meta.title)
    setDescription(draft.meta.description)
    setUpdatedAt(draft.meta.updatedAt)
  }, [draft])

  /** 把表单值写入草稿后再整包发布，避免直接修改共享对象 */
  const handleSave = () => {
    if (!draft) return
    const next = { ...draft, meta: { ...draft.meta, title, description, updatedAt } }
    updateDraft(() => next)
    void save(next)
  }

  return (
    <View className={styles.page}>
      <Text className={styles.crumb} onClick={goAdminHome}>← 返回管理台</Text>
      <Text className={styles.title}>站点设置</Text>
      <Text className={styles.subtitle}>这些信息展示在首页总览区</Text>
      {message ? <Text className={styles.message}>{message}</Text> : null}

      <View className={styles.form}>
        <Input className={styles.input} placeholder='站点标题' value={title} onInput={(e) => setTitle(e.detail.value)} />
        <Input className={styles.input} placeholder='更新日期 YYYY-MM-DD' value={updatedAt} onInput={(e) => setUpdatedAt(e.detail.value)} />
        <Textarea
          className={styles.textarea}
          placeholder='知识库介绍'
          value={description}
          onInput={(e) => setDescription(e.detail.value)}
        />
        <View className={styles.buttons}>
          <View className={`${styles.button} ${styles.primary}`} onClick={handleSave}>
            {saving ? '发布中…' : '保存并发布'}
          </View>
        </View>
      </View>
    </View>
  )
}

/** 管理端设置页入口 */
export default function AdminSettings() {
  return <AdminGate><AdminSettingsContent /></AdminGate>
}
