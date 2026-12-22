import { Input, Text, View } from '@tarojs/components'
import { useRouter } from '@tarojs/taro'
import { useMemo, useState } from 'react'
import { asset } from '@/assets/icons'
import AppShell from '@/components/layout/AppShell'
import EntryListItem from '@/components/knowledge/EntryListItem'
import { EmptyState, Skeleton } from '@/components/ui'
import { useCatalog, useUserLibrary } from '@/hooks/useKnowledge'
import { searchEntries } from '@/services/knowledge'
import { goEntry } from '@/router'
import type { DirectionId } from '@/types/knowledge'
import styles from './index.module.scss'

/**
 * 收藏与阅读历史：本地用户态的两个派生视图，支持方向与关键词过滤。
 *
 * 计数与列表同源：收藏计数用的是解析后的收藏条目数（favoriteEntries.length），
 * 列表渲染的也是同一份数据，因此不会出现「计数有数、列表为空」的矛盾状态。
 * 条目 ID 漂移导致找不回的收藏归入失效收藏，单独提示并允许清理，不计入计数。
 */
export default function Favorites() {
  const router = useRouter()
  const [tab, setTab] = useState<'favorites' | 'history'>(router.params.tab === 'history' ? 'history' : 'favorites')
  const [directionId, setDirectionId] = useState<DirectionId | ''>('')
  const [keyword, setKeyword] = useState('')
  const { catalog, isLoading } = useCatalog()
  const {
    favoriteEntries,
    staleFavorites,
    recoveredFavoriteCount,
    history,
    clearReadHistory,
    clearStaleFavorites
  } = useUserLibrary()

  /**
   * 阅读历史命中的条目：按当前目录过滤。
   * 为什么要过滤：内容重新发布后历史里的旧 ID 会失效，
   * 不过滤就会出现与收藏同样的「计数有数、列表为空」。
   */
  const historyEntries = useMemo(() => {
    if (!catalog) return []
    return history
      .map((item) => catalog.entries.find((entry) => entry.id === item.entryId))
      // find 未命中返回 undefined（不是 null）：必须同时排除 null 与 undefined，
      // 否则失效的历史 ID 会留下 undefined，渲染 visible.map(entry => entry.id) 时崩溃。
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null && entry !== undefined)
  }, [catalog, history])

  /**
   * 当前标签页的条目集合：收藏用解析后的收藏条目，历史用阅读历史命中的条目。
   * 两者都先经过目录过滤，保证列表里出现的条目一定是当前目录中真实存在的。
   */
  const entries = useMemo(
    () => (tab === 'favorites' ? favoriteEntries : historyEntries),
    [favoriteEntries, historyEntries, tab]
  )

  /** 在已收藏/已读范围内复用全库检索函数，避免重复实现匹配规则 */
  const visible = useMemo(() => {
    if (!catalog) return []
    const scoped = { ...catalog, entries }
    return searchEntries(scoped, keyword, '', directionId)
  }, [catalog, entries, keyword, directionId])

  /** 收藏计数：与下方列表同源，失效收藏不计入 */
  const favoriteCount = favoriteEntries.length
  /** 阅读历史计数：与历史列表同源，只计仍存在于当前目录的条目 */
  const historyCount = historyEntries.length
  /** 失效收藏数：目录里已找不到的收藏，需要提示用户 */
  const staleCount = staleFavorites.length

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
          <Text>收藏（{favoriteCount}）</Text>
        </View>
        <View
          className={`${styles.tab}${tab === 'history' ? ` ${styles.tabActive}` : ''}`}
          onClick={() => setTab('history')}
        >
          <Text>阅读历史（{historyCount}）</Text>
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

      {/*
        失效收藏提示：内容被移除或改名的收藏无法展示，单独说明并提供一键清理，
        避免它们静默地把计数撑大却渲染不出条目。
      */}
      {tab === 'favorites' && staleCount > 0 ? (
        <View className={styles.staleBar}>
          <Text className={styles.staleText}>
            {recoveredFavoriteCount > 0
              ? `有 ${staleCount} 条收藏因内容更新已自动匹配到新条目`
              : `有 ${staleCount} 条收藏的内容已不存在`}
          </Text>
          <Text className={styles.staleAction} onClick={() => clearStaleFavorites()}>
            清理
          </Text>
        </View>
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
