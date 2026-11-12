import { View, Text, Button } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useCallback, useEffect, useState } from 'react'
import AdminGate from '@/components/AdminGate'
import { SafeAreaTop, designStyles as ds } from '@/components/design'
import { listQuestions, updateQuestion } from '@/services/admin.api'
import type { QuestionItem, QuestionKind } from '@/types'
import styles from './index.module.scss'

const KIND_LABEL: Record<QuestionKind, string> = {
  essay: '问答',
  single: '单选',
  multiple: '多选',
  judge: '判断'
}

export default function AdminQuestionsPage() {
  return (
    <AdminGate>
      <AdminQuestionsContent />
    </AdminGate>
  )
}

function AdminQuestionsContent() {
  const [docId, setDocId] = useState('')
  const [items, setItems] = useState<QuestionItem[]>([])

  useEffect(() => {
    const params = Taro.getCurrentInstance().router?.params
    if (params?.docId) setDocId(params.docId)
  }, [])

  const refresh = useCallback(() => {
    if (docId) listQuestions(docId).then(setItems).catch(() => setItems([]))
  }, [docId])

  useEffect(() => {
    refresh()
  }, [refresh])

  const changeKind = async (q: QuestionItem, kind: QuestionKind) => {
    await updateQuestion(q.id, { kind })
    refresh()
  }
  const togglePublish = async (q: QuestionItem) => {
    const next: QuestionItem['status'] = q.status === 'published' ? 'draft' : 'published'
    await updateQuestion(q.id, { status: next })
    refresh()
  }

  return (
    <View className={`${ds.page} ${styles.adminQuestions}`}>
      <SafeAreaTop />
      <View className={ds.section}>
        <Text className={ds.sectionTitle}>题目配置（{docId}）</Text>
      </View>
      {items.map((q) => (
        <View key={q.id} className={styles.row}>
          <Text className={styles.name}>
            {q.order}. {q.title}
          </Text>
          <Text className={styles.kind}>题型：{KIND_LABEL[q.kind]}</Text>
          <View className={styles.actions}>
            <Button size='mini' onClick={() => changeKind(q, 'essay')}>
              问答
            </Button>
            <Button size='mini' onClick={() => changeKind(q, 'single')}>
              单选
            </Button>
            <Button size='mini' onClick={() => changeKind(q, 'multiple')}>
              多选
            </Button>
            <Button size='mini' onClick={() => changeKind(q, 'judge')}>
              判断
            </Button>
            <Button
              size='mini'
              type={q.status === 'published' ? 'warn' : 'primary'}
              onClick={() => togglePublish(q)}
            >
              {q.status === 'published' ? '下架' : '发布'}
            </Button>
          </View>
        </View>
      ))}
    </View>
  )
}
