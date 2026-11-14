import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import AdminGate from '@/components/AdminGate'
import { Icon, designStyles as ds } from '@/components/design'
import { usePracticeConfig } from '@/hooks/useAppData'
import { QUIZ_COUNT_MAX, QUIZ_COUNT_MIN } from '@/services/repository'
import styles from './index.module.scss'

/**
 * 管理台「练习设置」页（D6）：配置两个互相独立的全局题量。
 *
 * 数据链路：usePracticeConfig → repository/state.ts（本地持久化）
 * → logic/quiz-engine.ts 读取 config 组卷 → 首页与小试牛刀动态展示。
 * 页面不直接读写存储、不引入页面私有字段，全部基于 docs/data-model.md §6.2。
 */

/** 步进器属性 */
interface StepperProps {
  /** 配置展示名 */
  label: string
  /** 配置说明 */
  desc: string
  /** 当前值 */
  value: number
  /** 值变更回调，入参为已做范围约束的新值 */
  onChange: (next: number) => void
}

/**
 * 题量步进器：在 [QUIZ_COUNT_MIN, QUIZ_COUNT_MAX] 内增减，边界自动禁用。
 * 用 View 自绘按钮，避免微信原生 button 默认配色/描边破坏品牌一致性。
 * @param props - 见 StepperProps
 * @returns 步进器视图
 */
function Stepper({ label, desc, value, onChange }: StepperProps) {
  const atMin = value <= QUIZ_COUNT_MIN
  const atMax = value >= QUIZ_COUNT_MAX

  /**
   * 按步长调整，并夹在合法范围内。
   * @param delta - 增量（+1 / -1）
   */
  const step = (delta: number): void => {
    const next = Math.min(QUIZ_COUNT_MAX, Math.max(QUIZ_COUNT_MIN, value + delta))
    if (next !== value) onChange(next)
  }

  return (
    <View className={styles.row}>
      <View className={styles.info}>
        <Text className={styles.label}>{label}</Text>
        <Text className={styles.desc}>{desc}</Text>
      </View>
      <View className={styles.stepper}>
        <View
          className={`${styles.stepBtn} ${atMin ? styles.stepBtnDisabled : ''}`}
          onClick={() => {
            if (!atMin) step(-1)
          }}
        >
          <Text className={styles.stepGlyph}>−</Text>
        </View>
        <Text className={styles.value}>{value}</Text>
        <View
          className={`${styles.stepBtn} ${atMax ? styles.stepBtnDisabled : ''}`}
          onClick={() => {
            if (!atMax) step(1)
          }}
        >
          <Text className={styles.stepGlyph}>+</Text>
        </View>
      </View>
    </View>
  )
}

/** 管理台练习设置页入口，统一由 AdminGate 守卫 */
export default function AdminSettingsPage() {
  const { config, updateConfig } = usePracticeConfig()

  /** 保存并给出可理解反馈（§7 错误处理） */
  const save = (): void => {
    void Taro.showToast({ title: '已保存，前端即时生效', icon: 'none' })
  }

  return (
    <AdminGate>
      <View className={`${ds.page} ${styles.page}`}>
        <View className={ds.section}>
          <Text className={ds.sectionTitle}>练习设置</Text>
        </View>
        <Text className={styles.subtitle}>全局生效 · 两项独立 · 无需发版</Text>

        <View className={styles.group}>
          <Stepper
            label='每日刷题条数'
            desc='首页每日刷题 · 当日题集固定可复现'
            value={config.dailyQuizCount}
            onChange={(dailyQuizCount) => updateConfig({ dailyQuizCount })}
          />
          <View className={styles.divider} />
          <Stepper
            label='开始练习条数'
            desc='小试牛刀即时抽题 · 每次重新随机'
            value={config.sessionQuizCount}
            onChange={(sessionQuizCount) => updateConfig({ sessionQuizCount })}
          />
        </View>

        <View className={styles.notice}>
          <Icon name='circlehelp.svg' className={styles.noticeIcon} />
          <Text className={styles.noticeText}>
            取值范围 {QUIZ_COUNT_MIN}–{QUIZ_COUNT_MAX} 条。每日卷按「日期 + 配置快照」生成，
            同日重复进入返回同一份；修改配置后次日生效。
          </Text>
        </View>

        <View className={styles.save} onClick={save}>
          <Text className={styles.saveText}>保存设置</Text>
        </View>
      </View>
    </AdminGate>
  )
}
