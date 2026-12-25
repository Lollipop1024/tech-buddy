import { Text, View } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { useState } from 'react'
import AppShell from '@/components/layout/AppShell'
import ThemeIcon from '@/components/design/ThemeIcon'
import EntryListItem from '@/components/knowledge/EntryListItem'
import { useCatalog, useSectionEntries } from '@/hooks/useKnowledge'
import { goCategory, goEntry } from '@/router'
import type { SortMode } from '@/types/knowledge'
import styles from './index.module.scss'

/** 章节详情：方向/章节元信息 + 编号知识点列表 + 同方向章节导航 */
export default function CategoryPage() {
  const router = useRouter()
  const sectionId = typeof router.params.id === 'string' ? router.params.id : ''
  const [sort, setSort] = useState<SortMode>('order')
  const { catalog } = useCatalog()
  const { section, direction, entries, isLoading } = useSectionEntries(sectionId, sort)
  const siblings = (catalog?.sections ?? []).filter(
    (item) => section && item.directionId === section.directionId && item.id !== section.id
  )

  return (
    <AppShell active='categories'>
      <View className={styles.header}>
        <View className={styles.back} onClick={() => Taro.navigateBack()}>
          <ThemeIcon name='arrowleft' state='active' size='sm' />
          <Text>返回专题索引</Text>
        </View>
        <Text className={styles.breadcrumb}>{direction?.name ?? '面试知识库'} / 章节</Text>
        <Text className={styles.title}>{section?.title ?? '章节'}</Text>
        <View className={styles.metaLine}>
          {section?.timeBudget ? <Text className={styles.metaTag}>建议 {section.timeBudget}</Text> : null}
          {section?.tier ? <Text className={styles.metaTag}>{section.tier}</Text> : null}
          <Text className={styles.count}>共 {entries.length} 条</Text>
        </View>
        {section?.sourcePath ? <Text className={styles.source}>来源文档：{section.sourcePath}</Text> : null}
        <View className={styles.sorts}>
          <View
            className={`${styles.sort}${sort === 'order' ? ` ${styles.sortActive}` : ''}`}
            onClick={() => setSort('order')}
          >
            <Text>按序号</Text>
          </View>
          <View
            className={`${styles.sort}${sort === 'updated' ? ` ${styles.sortActive}` : ''}`}
            onClick={() => setSort('updated')}
          >
            <Text>按更新</Text>
          </View>
        </View>
      </View>

      <View className={styles.list}>
        {isLoading ? <Text className={styles.empty}>正在加载目录…</Text> : null}
        {!isLoading && entries.length === 0 ? <Text className={styles.empty}>该章节暂无内容</Text> : null}
        {entries.map((entry) => (
          <EntryListItem
            key={entry.id}
            entry={entry}
            index={sort === 'order' ? entry.order : null}
            onClick={() => goEntry(entry.id, true, 0, entry.directionId)}
          />
        ))}
      </View>

      {siblings.length > 0 ? (
        <View className={styles.siblings}>
          <Text className={styles.siblingsTitle}>同方向其他章节</Text>
          <View className={styles.chips}>
            {siblings.map((item) => (
              <View key={item.id} className={styles.chip} onClick={() => goCategory(item.id)}>
                <Text>{item.title}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </AppShell>
  )
}
