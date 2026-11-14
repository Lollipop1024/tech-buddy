import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useEffect, useState } from 'react'
import AdminGate from '@/components/AdminGate'
import { Icon, designStyles as ds } from '@/components/design'
import { listQuestions } from '@/services/admin.api'
import type { Difficulty, QuestionItem, QuestionKind } from '@/types'
import styles from './index.module.scss'

/**
 * 题目详情页（只读预览）：从「题库管理」点击某题库进入。
 * 数据来自 questions 集合的 listQuestions，字段以 replaceBundle 落库结构为准
 * （题干在 title/content/question 三处兼容，旧数据可能只有 question）。
 * 不提供单题编辑：题目由 admin-tool 生成后整包覆盖，端上改动会被下次上传覆盖。
 */

const KIND_LABEL: Record<QuestionKind, string> = {
  essay: '问答',
  single: '单选',
  multiple: '多选',
  judge: '判断'
}

const DIFF_LABEL: Record<Difficulty, string> = {
  easy: '简单',
  medium: '中等',
  hard: '困难'
}

/** 云端记录可能缺少 title/order（历史上传只写 question），此处统一归一化 */
type RawQuestion = QuestionItem & { question?: string }
interface QuestionRow {
  id: string
  seq: number
  stem: string
  kind: QuestionKind
  difficulty?: Difficulty
  options: { key: string; text: string }[]
  answerKeys: string[]
  answer: string
  tags: string[]
}

function normalize(raw: RawQuestion, index: number): QuestionRow {
  return {
    id: raw.id || `q-${index}`,
    seq: typeof raw.order === 'number' ? raw.order : index + 1,
    stem: raw.title || raw.content || raw.question || '（无题干）',
    kind: (raw.kind || raw.type || 'essay') as QuestionKind,
    difficulty: raw.difficulty,
    options: Array.isArray(raw.options) ? raw.options : [],
    answerKeys: Array.isArray(raw.answerKeys) ? raw.answerKeys : [],
    answer: raw.answer || '',
    tags: Array.isArray(raw.tags) ? raw.tags : []
  }
}

export default function AdminQuestionsPage() {
  return (
    <AdminGate>
      <AdminQuestionsContent />
    </AdminGate>
  )
}

function AdminQuestionsContent() {
  const [docName, setDocName] = useState('')
  const [docNote, setDocNote] = useState('')
  const [items, setItems] = useState<QuestionRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const params = Taro.getCurrentInstance().router?.params ?? {}
    const docId = params.docId ? decodeURIComponent(params.docId) : ''
    setDocName(params.name ? decodeURIComponent(params.name) : docId)
    setDocNote(params.note ? decodeURIComponent(params.note) : '')
    if (!docId) {
      setLoading(false)
      return
    }
    listQuestions(docId)
      .then((list) => setItems((list as RawQuestion[]).map(normalize)))
      .catch((err) => {
        // eslint-disable-next-line no-console
        console.error('[questions] 加载题目失败', err)
        setItems([])
      })
      .finally(() => setLoading(false))
  }, [])

  return (
    <View className={`${ds.page} ${styles.adminQuestions}`}>
      <View className={styles.header}>
        <View className={ds.section}>
          <Text className={styles.title}>{docName || '题目详情'}</Text>
          {items.length > 0 && (
            <View className={styles.countChip}>
              <Text className={styles.countText}>{items.length} 道题</Text>
            </View>
          )}
        </View>
        <Text className={styles.headerSub}>只读预览 · 题目由 admin-tool 生成后整包上传</Text>
        {docNote ? (
          <View className={styles.docNote}>
            <View className={styles.docNoteAccent} />
            <Text className={styles.docNoteLabel}>备注</Text>
            <Text className={styles.docNoteText}>{docNote}</Text>
          </View>
        ) : null}
      </View>

      {loading && <Text className={styles.loading}>加载中…</Text>}

      {!loading && items.length === 0 && (
        <View className={styles.empty}>
          <Icon name='filequestion.svg' className={styles.emptyIcon} />
          <Text className={styles.emptyTitle}>该题库暂无题目</Text>
          <Text className={styles.emptyText}>
            可能是旧数据缺少题目字段，请在 admin-tool 重新导出 bundle 并上传。
          </Text>
        </View>
      )}

      {!loading &&
        items.map((q) => (
          <View key={q.id} className={styles.qCard}>
            <View className={styles.qHead}>
              <View className={styles.seq}>
                <Text className={styles.seqText}>{q.seq}</Text>
              </View>
              <View className={styles.tagRow}>
                <Text className={styles.kindTag}>{KIND_LABEL[q.kind] ?? '题目'}</Text>
                {q.difficulty ? (
                  <Text className={styles.diffTag}>{DIFF_LABEL[q.difficulty] ?? q.difficulty}</Text>
                ) : null}
              </View>
            </View>

            <Text className={styles.stem}>{q.stem}</Text>

            {q.options.length > 0 && (
              <View className={styles.options}>
                {q.options.map((o) => {
                  const correct = q.answerKeys.includes(o.key)
                  return (
                    <View
                      key={o.key}
                      className={`${styles.option} ${correct ? styles.optionCorrect : ''}`}
                    >
                      <Text
                        className={`${styles.optionKey} ${correct ? styles.optionKeyCorrect : ''}`}
                      >
                        {o.key}
                      </Text>
                      <Text className={styles.optionText}>{o.text}</Text>
                    </View>
                  )
                })}
              </View>
            )}

            {q.answer ? (
              <View className={styles.answerBox}>
                <Text className={styles.answerLabel}>答案</Text>
                <Text className={styles.answerText}>{q.answer}</Text>
              </View>
            ) : null}

            {q.tags.length > 0 && (
              <View className={styles.chipRow}>
                {q.tags.map((t) => (
                  <Text key={t} className={styles.chip}>
                    {t}
                  </Text>
                ))}
              </View>
            )}
          </View>
        ))}

      {!loading && items.length > 0 && (
        <View className={styles.footHint}>
          <Icon name='circlehelp.svg' className={styles.footIcon} />
          <Text className={styles.footText}>
            需要修改题目内容？请在 admin-tool 调整后重新导出 bundle，上传新版本即可整包覆盖。
          </Text>
        </View>
      )}
    </View>
  )
}
