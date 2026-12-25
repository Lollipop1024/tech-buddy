import { Input, Text, View } from '@tarojs/components'
import { nextTick, useRouter } from '@tarojs/taro'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import AppShell from '@/components/layout/AppShell'
import ThemeIcon from '@/components/design/ThemeIcon'
import EntryListItem from '@/components/knowledge/EntryListItem'
import { Skeleton } from '@/components/ui'
import { useCatalog, useSearchEntries, useSectionViews } from '@/hooks/useKnowledge'
import { decodeQueryParam, goCategory, goEntry } from '@/router'
import type { DirectionId } from '@/types/knowledge'
import styles from './index.module.scss'

/** 组织方式：按章节（默认）或按更新时间 */
type OrganizeMode = 'section' | 'updated'

/**
 * 方向 chip 选中样式：方向 ID → 主题方向色变量。
 * 颜色来自 themes.ts 的 --dir-*，与首页方向卡片保持一致；未命中时回退品牌主色。
 * @param id - 方向标识
 * @returns 选中态内联样式；全部方向不设置（用默认 chipActive）
 */
function directionChipStyle(id: DirectionId): CSSProperties {
  const vars: Record<DirectionId, string> = {
    frontend: 'var(--dir-frontend)',
    backend: 'var(--dir-backend)',
    ai: 'var(--dir-ai)',
    scenario: 'var(--dir-scenario)'
  }
  return { borderColor: vars[id], background: vars[id], color: '#fff' }
}

/** 全库索引：方向筛选 + 关键词检索 + 章节分组 */
export default function Categories() {
  const router = useRouter()
  const initialDirection = decodeQueryParam(router.params.direction)
  const initialKeyword = decodeQueryParam(router.params.keyword)
  const initialMode = decodeQueryParam(router.params.mode)
  // 仅首页搜索入口会透传 focus=1；直接点底部 tab 或通过方向/最近更新入口进来均不带此参数。
  const shouldFocus = decodeQueryParam(router.params.focus) === '1'
  const [directionId, setDirectionId] = useState<DirectionId | ''>(initialDirection as DirectionId | '')
  const [keyword, setKeyword] = useState(initialKeyword)
  // 只有「首页搜索入口且无关键词」才自动聚焦输入框，用户可直接打字，无需再点一次。
  // 直接点底部 tab 进入、带关键词跳转（如桌面快捷搜索）或带方向/时间视图进入时，
  // 用户并非来输入，不抢焦点弹键盘。
  //
  // 为什么初始值是 false、挂载后再置 true：
  // 小程序 input 的 focus 若首次渲染就是 true，往往不触发聚焦（组件挂载时序问题）。
  // 必须先渲染 focus=false，再改成 true，产生一次属性变化才会真正聚焦并弹出键盘。
  const [autoFocus, setAutoFocus] = useState(false)
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (initialKeyword || !shouldFocus) return
    // nextTick 等 Taro 把 focus=false 渲染提交，再置 true 产生属性变化；
    // 加一层 setTimeout 兜底，应对部分小程序版本 nextTick 先于 input 挂载的情况。
    nextTick(() => {
      const timer = setTimeout(() => setAutoFocus(true), 60)
      focusTimerRef.current = timer
    })
    return () => {
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current)
    }
  }, [initialKeyword, shouldFocus])
  // 首页「最近更新」入口带 mode=updated 直达时间视图，不带参数时仍按章节浏览。
  const [mode, setMode] = useState<OrganizeMode>(initialMode === 'updated' ? 'updated' : 'section')
  const { catalog, info } = useCatalog()
  const { views, isLoading } = useSectionViews(directionId)
  const { results } = useSearchEntries(keyword, '', directionId)
  const isSearching = keyword.trim().length > 0

  /** 更新时间视图：当前方向下全部条目按更新日期倒序 */
  const updatedEntries = views
    .flatMap((view) => view.entries)
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.order - b.order)

  return (
    <AppShell active='categories'>
      <View className={styles.header}>
        <Text className={styles.title}>专题分类索引</Text>
        <Text className={styles.subtitle}>按技术方向与章节浏览全部面试知识点</Text>
      </View>

      <View className={styles.toolbar}>
        <Input
          className={styles.search}
          placeholder='搜索知识点、章节或标签'
          value={keyword}
          focus={autoFocus}
          confirmType='search'
          onInput={(event) => setKeyword(event.detail.value)}
        />
        <View className={styles.modes}>
          <View
            className={`${styles.mode}${mode === 'section' ? ` ${styles.modeActive}` : ''}`}
            onClick={() => setMode('section')}
          >
            <Text>按章节</Text>
          </View>
          <View
            className={`${styles.mode}${mode === 'updated' ? ` ${styles.modeActive}` : ''}`}
            onClick={() => setMode('updated')}
          >
            <Text>按更新时间</Text>
          </View>
        </View>
      </View>

      <View className={styles.directions}>
        <View
          className={`${styles.chip}${directionId === '' ? ` ${styles.chipActive}` : ''}`}
          onClick={() => setDirectionId('')}
        >
          <Text>全部方向</Text>
        </View>
        {(catalog?.directions ?? []).map((direction) => (
          <View
            key={direction.id}
            className={styles.chip}
            style={directionId === direction.id ? directionChipStyle(direction.id) : undefined}
            onClick={() => setDirectionId(direction.id)}
          >
            <Text>{direction.name}</Text>
          </View>
        ))}
      </View>

      {info.warning ? <Text className={styles.notice}>{info.warning}</Text> : null}

      {/* 目录加载中给骨架屏，避免列表区域空白等待 */}
      {isLoading ? (
        <View className={styles.loadingArea}>
          <Skeleton height='200px' />
          <Skeleton height='200px' style={{ marginTop: 12 }} />
        </View>
      ) : isSearching ? (
        <View className={styles.section}>
          <View className={styles.sectionHead}>
            <Text className={styles.sectionTitle}>搜索结果（{results.length}）</Text>
          </View>
          {results.length === 0 ? (
            <Text className={styles.empty}>未找到匹配内容，试试其他关键词</Text>
          ) : (
            <View className={styles.list}>
              {results.map((entry) => (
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
        </View>
      ) : mode === 'section' ? (
        // 章节模式只展示专题名称，点击整行进入专题列表（page/category），再点条目进入详情；
        // 不在索引页展开条目，避免一屏内容过重且入口层级混乱。
        <View className={styles.sectionList}>
          {views.map(({ section, direction, entries }) => (
            <View key={section.id} className={styles.sectionRow} onClick={() => goCategory(section.id)}>
              <View className={styles.sectionIcon}>
                <ThemeIcon name='bookopen' size='md' state='active' />
              </View>
              <View className={styles.sectionBody}>
                <Text className={styles.sectionName}>{section.title}</Text>
                <Text className={styles.sectionMeta}>
                  {direction?.name ?? '未分类'}{section.timeBudget ? ` · ${section.timeBudget}` : ''}
                </Text>
              </View>
              <Text className={styles.sectionCount}>{entries.length}</Text>
              <ThemeIcon name='arrowright' state='active' size='sm' className={styles.sectionArrow} />
            </View>
          ))}
        </View>
      ) : (
        <View className={styles.section}>
          <View className={styles.sectionHead}>
            <Text className={styles.sectionTitle}>最近更新（{updatedEntries.length}）</Text>
          </View>
          <View className={styles.list}>
            {updatedEntries.map((entry) => (
              <EntryListItem
                key={entry.id}
                entry={entry}
                index={null}
                showSection
                onClick={() => goEntry(entry.id, true, 0, entry.directionId)}
              />
            ))}
          </View>
        </View>
      )}
    </AppShell>
  )
}
