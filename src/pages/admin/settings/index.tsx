import { View, Text, Button } from '@tarojs/components'
import Taro from '@tarojs/taro'
import AdminGate from '@/components/AdminGate'
import { SafeAreaTop, designStyles as ds } from '@/components/design'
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
 * @param props - 见 StepperProps
 * @returns 步进器视图
 */
function Stepper({ label, desc, value, onChange }: StepperProps) {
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
        <Button
          size='mini'
          className={styles.stepBtn}
          disabled={value <= QUIZ_COUNT_MIN}
          onClick={() => step(-1)}
        >
          −
        </Button>
        <Text className={styles.value}>{value}</Text>
        <Button
          size='mini'
          className={styles.stepBtn}
          disabled={value >= QUIZ_COUNT_MAX}
          onClick={() => step(1)}
        >
          +
        </Button>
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
        <SafeAreaTop />
        <View className={ds.section}>
          <Text className={ds.sectionTitle}>练习设置</Text>
        </View>
        <Text className={styles.subtitle}>全局生效 · 两项独立 · 无需发版</Text>

        <Stepper
          label='每日刷题条数'
          desc='首页每日刷题 · 当日题集固定可复现'
          value={config.dailyQuizCount}
          onChange={(dailyQuizCount) => updateConfig({ dailyQuizCount })}
        />
        <Stepper
          label='开始练习条数'
          desc='小试牛刀即时抽题 · 每次重新随机'
          value={config.sessionQuizCount}
          onChange={(sessionQuizCount) => updateConfig({ sessionQuizCount })}
        />

        <View className={styles.notice}>
          <Text className={styles.noticeText}>
            取值范围 {QUIZ_COUNT_MIN}–{QUIZ_COUNT_MAX} 条。每日卷按「日期 + 配置快照」生成，
            同日重复进入返回同一份；修改配置后次日生效。
          </Text>
        </View>

        <Button type='primary' className={styles.save} onClick={save}>
          保存设置
        </Button>
      </View>
    </AdminGate>
  )
}
