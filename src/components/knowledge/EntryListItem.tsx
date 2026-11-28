/**
 * 知识点条目列表项：参考页面的「序号 + 标题」结构，补充章节与标签。
 * 供首页、专题、收藏、检索结果复用；摘要与标签经过面向读者的清洗。
 */
import { Text, View } from '@tarojs/components'
import { displaySummary, displayTags, displayTitle } from '@/services/knowledge'
import type { KnowledgeEntry } from '@/types/knowledge'
import styles from './EntryListItem.module.scss'

export interface EntryListItemProps {
  entry: KnowledgeEntry
  /** 列表序号；为 null 时不显示序号 */
  index: number | null
  /** 是否展示章节徽标；章节详情列表内重复显示时可关闭 */
  showSection?: boolean
  onClick?: () => void
}

/** 单条知识点入口 */
export default function EntryListItem({ entry, index, showSection = false, onClick }: EntryListItemProps) {
  // 标题经展示层清洗：剥离源文档残留的 `行内代码` 等行内 Markdown 标记
  const title = displayTitle(entry.title)
  const summary = displaySummary(entry)
  const tags = displayTags(entry)
  return (
    <View className={styles.item} onClick={onClick}>
      {index !== null ? <Text className={styles.index}>{String(index).padStart(2, '0')}</Text> : null}
      <View className={styles.body}>
        <Text className={styles.title}>{title}</Text>
        {summary ? <Text className={styles.summary}>{summary}</Text> : null}
        <View className={styles.meta}>
          {showSection && entry.sectionTitle ? <Text className={styles.section}>{entry.sectionTitle}</Text> : null}
          <Text className={styles.time}>更新 {entry.updatedAt || '—'}</Text>
          <Text className={styles.dot}>·</Text>
          <Text className={styles.time}>约 {entry.minutes} 分钟</Text>
          {tags.map((tag) => (
            <Text key={tag} className={styles.tag}>{tag}</Text>
          ))}
        </View>
      </View>
    </View>
  )
}
