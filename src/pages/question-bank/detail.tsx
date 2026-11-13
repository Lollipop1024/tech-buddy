import { Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useMemo } from 'react'
import { Icon, SafeAreaTop, designStyles as ds } from '@/components/design'
import { ContentBlockView } from '@/components/content-block/ContentBlockView'
import { isBankUnitReadonly, useBundleIndex, useFavorites } from '@/hooks/useAppData'
import type { BankUnit, CategoryKey, Difficulty } from '@/types'
import styles from './detail.module.scss'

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

/**
 * 题库阅读详情页（新增）：展示单条 bank 单元的题干、答案与原文块。
 * - 场景题（categoryKey==='scenario'）：仅阅读，展示参考答案与逐字原文，不提供作答入口；
 * - 普通题：展示答案与解析，并提供「去练习」入口跳转到小试牛刀。
 * 两者均支持收藏（targetType='bank'）用于记忆。
 */
export default function BankDetail() {
  const { data, isLoading } = useBundleIndex()
  const router = Taro.getCurrentInstance().router
  const rawUnitId = router?.params?.unitId ?? ''

  // 列表页经 encodeURIComponent 传参，此处安全解码（异常时回退原串）
  const unitId = useMemo(() => {
    try {
      return decodeURIComponent(rawUnitId)
    } catch {
      return rawUnitId
    }
  }, [rawUnitId])

  const unit = useMemo<BankUnit | null>(() => (data ? data.bankByUnitId.get(unitId) ?? null : null), [data, unitId])
  const { toggle, isFavorited } = useFavorites()
  const fav = unit ? isFavorited('bank', unit.unitId) : false

  const back = () => Taro.navigateBack()
  const goPractice = () => Taro.navigateTo({ url: '/pages/practice/index' })

  const notFound = !isLoading && !unit

  return (
    <View className={`${ds.page} ${styles.page}`}>
      <SafeAreaTop />
      {/* 自定义头部：返回 + 标题 + 收藏 */}
      <View className={styles.header}>
        <View className={styles.backBtn} onClick={back}>
          <Icon name='chevronleft.svg' className={styles.backIcon} />
        </View>
        <Text className={styles.hTitle}>{unit && isBankUnitReadonly(unit) ? '场景题 · 仅阅读' : '题目详情'}</Text>
        {unit && (
          <View className={styles.favBtn} onClick={() => toggle('bank', unit.unitId, unit.topicId)}>
            <Icon name={fav ? 'star-filled.svg' : 'star.svg'} className={styles.favIcon} />
          </View>
        )}
      </View>

      <View className={styles.body}>
        {notFound ? (
          <View className={styles.tipBox}>
            <Text className={styles.tip}>题目不存在或已失效</Text>
          </View>
        ) : (
          unit && (
            <DetailContent
              unit={unit}
              readonly={isBankUnitReadonly(unit)}
              onPractice={goPractice}
              mediaBase={data?.bundle.mediaBase ?? ''}
            />
          )
        )}
        {isLoading && <Text className={styles.tip}>加载中…</Text>}
      </View>
    </View>
  )
}

/** 详情内容：根据是否只读（场景题）渲染不同区块，确保场景题无作答入口 */
function DetailContent({
  unit,
  readonly,
  onPractice,
  mediaBase
}: {
  unit: BankUnit
  readonly: boolean
  onPractice: () => void
  mediaBase: string
}) {
  return (
    <>
      {/* 标识区：场景题高亮「仅阅读」，明确与普通题区分 */}
      <View className={styles.tagRow}>
        <Text className={readonly ? styles.tagRead : styles.tag}>{CATEGORY_LABEL[unit.categoryKey]}</Text>
        <Text className={styles.tag}>{DIFFICULTY_LABEL[unit.difficulty]}</Text>
        {readonly && <Text className={styles.readOnlyBadge}>仅阅读 · 不计入练习与统计</Text>}
      </View>

      {/* 题干 */}
      <View className={styles.section}>
        <Text className={styles.sectionLabel}>题干</Text>
        <Text className={styles.stem}>{unit.stem}</Text>
      </View>

      {readonly ? (
        <>
          <View className={styles.section}>
            <Text className={styles.sectionLabel}>参考答案</Text>
            <Text className={styles.answer}>{unit.answer}</Text>
          </View>
          {unit.blocks.length > 0 && (
            <View className={styles.section}>
              <Text className={styles.sectionLabel}>原文</Text>
              <ContentBlockView blocks={unit.blocks} mediaBase={mediaBase} />
            </View>
          )}
          <View className={styles.tipBox}>
            <Text className={styles.tip}>本题为开放场景题，仅供阅读记忆，不参与答题、进度统计与评分。</Text>
          </View>
        </>
      ) : (
        <>
          <View className={styles.section}>
            <Text className={styles.sectionLabel}>答案</Text>
            <Text className={styles.answer}>{unit.answer}</Text>
          </View>
          {unit.analysis && (
            <View className={styles.section}>
              <Text className={styles.sectionLabel}>解析</Text>
              <Text className={styles.analysis}>{unit.analysis}</Text>
            </View>
          )}
          {/* 普通题提供「去练习」入口，跳转到小试牛刀 */}
          <View className={styles.practiceBtn} onClick={onPractice}>
            <Icon name='play.svg' className={styles.practiceIcon} />
            <Text className={styles.practiceText}>去练习</Text>
          </View>
        </>
      )}
    </>
  )
}
