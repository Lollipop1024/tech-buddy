import { Input, Text, View } from '@tarojs/components'
import { useRouter } from '@tarojs/taro'
import { useMemo, useState } from 'react'
import { asset } from '@/assets/icons'
import AppShell from '@/components/layout/AppShell'
import EntryListItem from '@/components/knowledge/EntryListItem'
import { EmptyState, Skeleton } from '@/components/ui'
import { useCatalog, useUserLibrary } from '@/hooks/useKnowledge'
import { findEntry, searchEntries } from '@/services/knowledge'
import { goEntry } from '@/router'
import type { DirectionId } from '@/types/knowledge'
import styles from './index.module.scss'

/** 收藏与阅读历史：本地用户态的两个派生视图，支持方向与关键词过滤 */
export default function Favorites() {
  const router = useRouter()
  const [tab, setTab] = useState<'favorites' | 'history'>(router.params.tab === 'history' ? 'history' : 'favorites')
  const [directionId, setDirectionId] = useState<DirectionId | ''>('')
  const [keyword, setKeyword] = useState('')
  const { catalog, isLoading } = useCatalog()
  const { favorites, history, clearReadHistory } = useUserLibrary()

  const entries = useMemo(() => {
    if (!catalog) return []
    const ids = tab === 'favorites' ? favorites : history.map((item) => item.entryId)
    return ids
      .map((id) => findEntry(catalog, id))
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
  }, [catalog, favorites, history, tab])

  /** 在已收藏/已读范围内复用全库检索函数，避免重复实现匹配规则 */
  const visible = useMemo(() => {
    if (!catalog) return []
    const scoped = { ...catalog, entries }
    return searchEntries(scoped, keyword, '', directionId)
  }, [catalog, entries, keyword, directionId])

  return (
    <AppShell active='favorites'>
      <View className={styles.header}>
        <Text className={styles.title}>我的收藏与历史</Text>
        <Text className={styles.subtitle}>收藏与阅读记录仅保存在本机</Text>
      </View>

      <View className={styles.tabs}>
        <View
          className={`${styles.tab}${tab === 'favorites' ? ` ${styles.tabActive}` : ''}`}
          onClick={() => setTab('favorites')}
        >
          <Text>收藏（{favorites.length}）</Text>
        </View>
        <View
          className={`${styles.tab}${tab === 'history' ? ` ${styles.tabActive}` : ''}`}
          onClick={() => setTab('history')}
        >
          <Text>阅读历史（{history.length}）</Text>
        </View>
      </View>

      <View className={styles.filters}>
        <Input
          className={styles.search}
          placeholder='在当前列表内搜索'
          value={keyword}
          onInput={(event) => setKeyword(event.detail.value)}
        />
        <View className={styles.chips}>
          <View
            className={`${styles.chip}${directionId === '' ? ` ${styles.chipActive}` : ''}`}
            onClick={() => setDirectionId('')}
          >
            <Text>全部</Text>
          </View>
          {(catalog?.directions ?? []).map((direction) => (
            <View
              key={direction.id}
              className={`${styles.chip}${directionId === direction.id ? ` ${styles.chipActive}` : ''}`}
              onClick={() => setDirectionId(direction.id)}
            >
              <Text>{direction.name}</Text>
            </View>
          ))}
        </View>
      </View>

      {tab === 'history' && history.length > 0 ? (
        <Text className={styles.clear} onClick={clearReadHistory}>清空历史</Text>
      ) : null}

      {isLoading ? (
        <View className={styles.loadingArea}>
          <Skeleton height='160px' />
          <Skeleton height='160px' style={{ marginTop: 12 }} />
        </View>
      ) : visible.length === 0 ? (
        <EmptyState
          icon={asset('bookmark.svg')}
          title={entries.length === 0
            ? (tab === 'favorites' ? '还没有收藏' : '暂无阅读记录')
            : '没有匹配内容'}
          desc={entries.length === 0
            ? (tab === 'favorites' ? '在知识点详情页点击「收藏」即可加入' : '打开任意知识点后会自动记录')
            : '试试更换方向或关键词'}
        />
      ) : (
        <View className={styles.list}>
          {visible.map((entry) => (
            <EntryListItem
              key={entry.id}
              entry={entry}
              index={null}
              showSection
              onClick={() => goEntry(entry.id, true, 0, entry.directionId)}
            />
          ))}
        </View>
      )}
    </AppShell>
  )
}
