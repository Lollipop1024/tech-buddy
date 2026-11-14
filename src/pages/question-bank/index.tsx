import { Input, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useState } from 'react'
import { Icon, SafeAreaTop, TabBar, designStyles as ds } from '@/components/design'
import { isBankUnitReadonly, useBankUnits, useCatalog, useFavorites } from '@/hooks/useAppData'
import type { BankUnit, CategoryKey, Difficulty } from '@/types'
import type { BankQuery } from '@/services/logic'
import styles from './index.module.scss'

/** 分类筛选：全部 / 各方向 / 仅阅读（场景题）。scenario 单元不提供作答入口，单独成组便于识别 */
const CATEGORY_FILTERS: Array<{ key: CategoryKey | 'all'; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'frontend', label: '前端' },
  { key: 'backend', label: '后端' },
  { key: 'ai', label: 'AI' },
  { key: 'scenario', label: '仅阅读' }
]

/** 一级分类中文名（categoryKey → 展示文案） */
const CATEGORY_LABEL: Record<CategoryKey, string> = {
  frontend: '前端',
  backend: '后端',
  ai: 'AI',
  scenario: '场景题'
}

/** 难度中文名（英文枚举 → 展示文案） */
const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: '简单',
  medium: '中等',
  hard: '困难'
}

/** 跳转到题目阅读详情页（unitId 经 encode 防止特殊字符破坏 query） */
function goDetail(unitId: string): void {
  Taro.navigateTo({ url: `/pages/question-bank/detail?unitId=${encodeURIComponent(unitId)}` })
}

/**
 * 单题卡片：展示题干、分类/难度标签；场景题额外显示「仅阅读」徽标，不提供作答入口。
 * 收藏为多态（targetType='bank'），场景题与普通题均可收藏用于记忆。
 */
function BankCard({ unit, onOpen }: { unit: BankUnit; onOpen: () => void }) {
  const { toggle, isFavorited } = useFavorites()
  const fav = isFavorited('bank', unit.unitId)
  const readonly = isBankUnitReadonly(unit)

  return (
    <View className={styles.groupCard} onClick={onOpen}>
      <View className={styles.cardMain}>
        <View className={styles.cardTop}>
          <Text className={styles.groupTitle} numberOfLines={2}>
            {unit.title || unit.stem}
          </Text>
          {readonly && <Text className={styles.readBadge}>仅阅读</Text>}
        </View>
        <View className={styles.tagRow}>
          <Text className={readonly ? styles.tagRead : styles.tag}>{CATEGORY_LABEL[unit.categoryKey]}</Text>
          <Text className={styles.tag}>{DIFFICULTY_LABEL[unit.difficulty]}</Text>
          {unit.tags.slice(0, 2).map((tag) => (
            <Text key={tag} className={styles.tag}>
              {tag}
            </Text>
          ))}
        </View>
      </View>
      <View className={styles.cardSide}>
        {/* 收藏按钮：stopPropagation 避免触发卡片跳转详情 */}
        <View
          className={styles.favBtn}
          onClick={(event) => {
            event.stopPropagation()
            toggle('bank', unit.unitId, unit.topicId)
          }}
        >
          <Icon name={fav ? 'star-filled.svg' : 'star.svg'} className={styles.favIcon} />
        </View>
        <Icon name='chevronright.svg' className={styles.groupArrow} />
      </View>
    </View>
  )
}

/**
 * 题库页（设计稿 Frame2340 改造）：白色头部（标题/副标题/搜索）→ 灰底内容区
 * （分类筛选 chips + 真实题目卡列表）→ 固定 tabBar。
 * 数据源由设计稿静态数据切换为真实 bank（含场景题），搜索与分类筛选提供真实交互。
 */
export default function QuestionBank() {
  const [keyword, setKeyword] = useState('')
  const [catIndex, setCatIndex] = useState(0)
  const { overview } = useCatalog()
  const filterKey = CATEGORY_FILTERS[catIndex].key
  const kw = keyword.trim()

  // 真实检索：分类筛选走 categoryKey，关键词搜题干/标题/标签
  const query: BankQuery =
    filterKey === 'all' ? { keyword: kw || undefined } : { categoryKey: filterKey, keyword: kw || undefined }
  const { units, isLoading } = useBankUnits(query)

  // 副标题用真实统计（D4）：区分可练习与仅阅读，明确场景题不计入练习
  const subtitle = overview
    ? `共 ${overview.totalUnits} 道题 · ${overview.practiceCount} 道可练习 · ${overview.readCount} 道仅阅读`
    : '面试题库'

  return (
    <View className={`${ds.page} ${styles.page}`}>
      {/* ===== 白色头部 ===== */}
      <View className={styles.header}>
        <SafeAreaTop />
        <View className={styles.titleRow}>
          <View className={styles.titleBox}>
            <Text className={styles.title}>题库</Text>
            <Text className={styles.subtitle}>{subtitle}</Text>
          </View>
          <View className={styles.roundBtn} onClick={() => Taro.showToast({ title: '已按下方标签筛选', icon: 'none' })}>
            <Icon name='filter.svg' className={styles.roundIcon} />
          </View>
        </View>
        <View className={styles.searchRow}>
          <View className={styles.searchBox}>
            <Icon name='search.svg' className={styles.searchIcon} />
            <Input
              className={styles.searchInput}
              value={keyword}
              placeholder='搜索题干、关键词'
              placeholderStyle='color:#98A1AE'
              onInput={(event) => setKeyword(event.detail.value)}
            />
          </View>
        </View>
      </View>

      <View className={styles.content}>
        {/* 分类筛选 chips：含「仅阅读」分组，场景题与普通题清晰区分 */}
        <View className={styles.filterRow}>
          <View className={styles.chips}>
            {CATEGORY_FILTERS.map((filter, index) => (
              <View
                key={filter.key}
                className={`${styles.chip}${index === catIndex ? ` ${styles.chipActive}` : ''}`}
                onClick={() => setCatIndex(index)}
              >
                <Text className={index === catIndex ? styles.chipTextActive : styles.chipText}>{filter.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* 题目列表（真实 bank 数据，含场景题） */}
        <View className={styles.groupList}>
          {units.map((unit) => (
            <BankCard key={unit.unitId} unit={unit} onOpen={() => goDetail(unit.unitId)} />
          ))}
          {!isLoading && units.length === 0 && <Text className={styles.empty}>没有找到相关题目</Text>}
        </View>
      </View>

      <TabBar active='bank' />
    </View>
  )
}
