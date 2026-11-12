import { View, Text, Button } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useCallback, useEffect, useState } from 'react'
import AdminGate from '@/components/AdminGate'
import { SafeAreaTop, designStyles as ds } from '@/components/design'
import {
  listDocuments,
  parseDocument,
  setDocumentStatus,
  removeDocument,
  renameDocument
} from '@/services/admin.api'
import type { DocumentMeta, DocumentStatus } from '@/types'
import styles from './index.module.scss'

// Taro 4 的 showModal 类型定义尚未覆盖微信基础库 2.17+ 的 editable 能力，
// 此处做局部类型扩展，避免为单一调用引入 any。
type EditableModalOption = {
  title: string
  content?: string
  editable?: boolean
}
type EditableModalResult = {
  confirm: boolean
  cancel: boolean
  content?: string
}

function showEditableModal(option: EditableModalOption): Promise<EditableModalResult> {
  return Taro.showModal(
    option as Parameters<typeof Taro.showModal>[0]
  ) as unknown as Promise<EditableModalResult>
}

const STATUS_LABEL: Record<DocumentStatus, string> = {
  uploaded: '已上传',
  parsed: '已解析',
  published: '已发布',
  archived: '已撤销'
}

export default function AdminDocumentsPage() {
  return (
    <AdminGate>
      <AdminDocumentsContent />
    </AdminGate>
  )
}

function AdminDocumentsContent() {
  const [docs, setDocs] = useState<DocumentMeta[]>([])

  const refresh = useCallback(() => {
    listDocuments().then(setDocs).catch(() => setDocs([]))
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const onParse = async (docId: string) => {
    try {
      await parseDocument(docId)
      Taro.showToast({ title: '解析完成', icon: 'success' })
    } catch {
      Taro.showToast({ title: '解析失败，请查看报告', icon: 'none' })
    }
    refresh()
  }
  const onPublish = async (docId: string) => {
    await setDocumentStatus(docId, 'published')
    refresh()
  }
  const onArchive = async (docId: string) => {
    await setDocumentStatus(docId, 'archived')
    refresh()
  }
  const onRemove = async (docId: string) => {
    await removeDocument(docId)
    refresh()
  }
  const onRename = async (doc: DocumentMeta) => {
    const r1 = await showEditableModal({
      title: '显示名',
      editable: true,
      content: doc.displayName
    })
    if (!r1.confirm) return
    const displayName = r1.content ?? doc.displayName
    const r2 = await showEditableModal({
      title: '分类',
      editable: true,
      content: doc.category
    })
    const category = r2.confirm ? r2.content ?? doc.category : doc.category
    await renameDocument(doc.docId, displayName, category)
    refresh()
  }

  return (
    <View className={`${ds.page} ${styles.adminDocs}`}>
      <SafeAreaTop />
      <View className={ds.section}>
        <Text className={ds.sectionTitle}>文档管理</Text>
      </View>
      {docs.map((d) => (
        <View key={d.docId} className={styles.row}>
          <Text className={styles.name}>{d.displayName}</Text>
          <Text className={styles.status}>状态：{STATUS_LABEL[d.status]}</Text>
          <View className={styles.actions}>
            <Button size='mini' onClick={() => onRename(d)}>
              重命名
            </Button>
            <Button size='mini' onClick={() => onParse(d.docId)}>
              解析
            </Button>
            <Button
              size='mini'
              onClick={() =>
                Taro.navigateTo({ url: `/pages/admin/questions/index?docId=${d.docId}` })
              }
            >
              题目
            </Button>
            <Button size='mini' type='primary' onClick={() => onPublish(d.docId)}>
              发布
            </Button>
            <Button size='mini' onClick={() => onArchive(d.docId)}>
              撤销
            </Button>
            <Button size='mini' type='warn' onClick={() => onRemove(d.docId)}>
              删除
            </Button>
          </View>
        </View>
      ))}
    </View>
  )
}
