import { Input, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useMemo, useState } from 'react'
import { Icon, SafeAreaTop, TabBar, designStyles as ds } from '@/components/design'
import { BANK_DATA } from '@/mock/design-data'
import styles from './index.module.scss'

/** 画布未设计详情/筛选弹层，辅助入口统一轻提示 */
function toast(title: string): void {
  void Taro.showToast({ title, icon: 'none' })
}

/** 排序方式：热度保持画布原始顺序，题量按题目数降序 */
type SortMode = 'hot' | 'count'

/**
 * 题量按设计稿格式展示：>=1000 显示「x.xk」（去尾随 .0），否则原值。
 * 设计稿题目卡左上角徽标为「1.2k / 860 / 1.5k / 640 / 470」这类紧凑写法。
 * @param count - 题目数量（原始整数，如 1200）
 * @returns 展示用字符串，如 '1.2k' / '860'
 */
function formatCount(count: number): string {
  if (count >= 1000) {
    return `${count / 1000}`.replace(/\.0$/, '') + 'k'
  }
  return String(count)
}

/**
 * 题库页（设计稿 Frame2340）
 * 白色头部（状态栏 + 标题/副标题/筛选 + 搜索框）→ 灰底内容区
 * （方向分类 / 筛选 chips + 排序 / 5 条题目卡）→ 固定 tabBar。
 * 搜索、题型筛选与排序在不改变画布结构的前提下提供真实交互。
 */
export default function QuestionBank() {
  const [keyword, setKeyword] = useState('')
  const [typeIndex, setTypeIndex] = useState(0)
  const [sortMode, setSortMode] = useState<SortMode>('hot')

  const groups = useMemo(() => {
    const type = BANK_DATA.filters[typeIndex]
    const key = keyword.trim()
    const filtered = BANK_DATA.groups.filter((group) => {
      // 「全部方向」不限制难度；其余 chip 按难度（简单/中等/困难）筛选
      if (type !== BANK_DATA.filters[0] && group.difficulty !== type) return false
      if (!key) return true
      return `${group.title}${group.category}${group.type}${group.difficulty}`.includes(key)
    })
    // 热度模式保持画布顺序，避免首屏与视觉稿不一致
    return sortMode === 'count' ? [...filtered].sort((a, b) => b.count - a.count) : filtered
  }, [keyword, typeIndex, sortMode])

  return (
    <View className={`${ds.page} ${styles.page}`}>
      {/* ===== 白色头部：状态栏 44 + 标题 43 + 搜索 38，间距 14 ===== */}
      <View className={styles.header}>
        <SafeAreaTop />
        <View className={styles.titleRow}>
          <View className={styles.titleBox}>
            <Text className={styles.title}>{BANK_DATA.title}</Text>
            <Text className={styles.subtitle}>{BANK_DATA.subtitle}</Text>
          </View>
          <View className={styles.roundBtn} onClick={() => toast('筛选题目')}>
            <Icon name='filter.svg' className={styles.roundIcon} />
          </View>
        </View>
        <View className={styles.searchRow}>
          <View className={styles.searchBox}>
            <Icon name='search.svg' className={styles.searchIcon} />
            <Input
              className={styles.searchInput}
              value={keyword}
              placeholder={BANK_DATA.placeholder}
              placeholderStyle='color:#98A1AE'
              onInput={(event) => setKeyword(event.detail.value)}
            />
          </View>
        </View>
      </View>

      <View className={styles.content}>
        {/* 方向分类 */}
        <View className={styles.block}>
          <View className={`${ds.section} ${styles.blockHead}`}>
            <Text className={ds.sectionTitle}>{BANK_DATA.categoryHeader.title}</Text>
          </View>
          <View className={styles.categoryRow}>
            {BANK_DATA.categories.map((category, index) => (
              <View
                key={category.title}
                className={`${styles.categoryCard}${index < BANK_DATA.categories.length - 1 ? ` ${styles.categoryGap}` : ''}`}
                onClick={() => toast(category.title)}
              >
                <Icon name={category.icon} className={styles.categoryIcon} />
                <Text className={styles.categoryLabel}>{category.title}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* 筛选 chips + 排序 */}
        <View className={styles.filterRow}>
          <View className={styles.chips}>
            {BANK_DATA.filters.map((filter, index) => (
              <View
                key={filter}
                className={`${styles.chip}${index === typeIndex ? ` ${styles.chipActive}` : ''}`}
                onClick={() => setTypeIndex(index)}
              >
                <Text className={index === typeIndex ? styles.chipTextActive : styles.chipText}>{filter}</Text>
              </View>
            ))}
          </View>
          <View className={styles.sortBox} onClick={() => setSortMode((prev) => (prev === 'hot' ? 'count' : 'hot'))}>
            <Text className={styles.sortLabel}>{sortMode === 'hot' ? BANK_DATA.sortLabel : '按题量排序'}</Text>
            <Text className={styles.sortAction}>{BANK_DATA.sortAction}</Text>
            <Icon name='arrowdownup.svg' className={styles.sortIcon} />
          </View>
        </View>

        {/* 题目列表 */}
        <View className={styles.groupList}>
          {groups.map((group) => (
            <View key={group.title} className={styles.groupCard} onClick={() => toast(group.title)}>
              <View className={styles.countBox}>
                <Text className={styles.countText}>{formatCount(group.count)}</Text>
              </View>
              <View className={styles.groupInfo}>
                <Text className={styles.groupTitle}>{group.title}</Text>
                <View className={styles.tagRow}>
                  <Text className={styles.tag}>{group.category}</Text>
                  <Text className={styles.tag}>{group.type}</Text>
                  <Text className={styles.tag}>{group.difficulty}</Text>
                </View>
                <Text className={styles.groupProgress}>{group.progress}</Text>
              </View>
              <Icon name='chevronright.svg' className={styles.groupArrow} />
            </View>
          ))}
          {groups.length === 0 && <Text className={styles.empty}>没有找到相关题目</Text>}
        </View>
      </View>

      <TabBar active='bank' />
    </View>
  )
}
