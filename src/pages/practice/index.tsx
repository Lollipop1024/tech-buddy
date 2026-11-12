import { Image, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { asset } from '@/assets/icons'
import { Icon, SafeAreaTop, TabBar, designStyles as ds } from '@/components/design'
import { PRACTICE_DATA } from '@/mock/design-data'
import { goTab } from '@/router'
import styles from './index.module.scss'

// 画布 2:188「小试牛刀」：页面配置（自定义导航）见同目录 index.config.ts，
// 状态栏与底部 tabBar 由 components/design 自绘。

/** 画布未设计详情/弹层，辅助入口统一用轻提示反馈 */
function toast(title: string): void {
  void Taro.showToast({ title, icon: 'none' })
}

/**
 * 小试牛刀页（设计稿 Frame2188）
 * 白色头部（状态栏 + 标题/副标题 + 时钟按钮）→ 灰底内容区
 * （今日推荐英雄卡 / 练习方式 / 今日练习目标 / 最近练习记录）→ 固定 tabBar。
 */
export default function Practice() {
  return (
    <View className={`${ds.page} ${styles.page}`}>
      {/* ===== 白色头部 ===== */}
      <View className={styles.header}>
        <SafeAreaTop />
        <View className={styles.titleRow}>
          <View className={styles.titleBox}>
            <Text className={styles.title}>{PRACTICE_DATA.title}</Text>
            <Text className={styles.subtitle}>{PRACTICE_DATA.subtitle}</Text>
          </View>
          <View className={styles.roundBtn} onClick={() => toast('练习提醒')}>
            <Icon name='clock.svg' className={styles.roundIcon} />
          </View>
        </View>
      </View>

      <View className={styles.content}>
        {/* 今日推荐练习：位图背景 + 62% 暗色遮罩 */}
        <View className={styles.hero}>
          <Image className={styles.heroBg} src={asset(PRACTICE_DATA.hero.background)} mode='aspectFill' />
          <View className={styles.heroMask} />
          <View className={styles.heroContent}>
            <Text className={styles.heroEyebrow}>{PRACTICE_DATA.hero.eyebrow}</Text>
            <Text className={styles.heroTitle}>{PRACTICE_DATA.hero.title}</Text>
            <Text className={styles.heroMeta}>{PRACTICE_DATA.hero.meta}</Text>
            <View className={styles.heroBtn} onClick={() => toast('即将开始随机抽题')}>
              <Icon name='play.svg' className={styles.heroBtnIcon} />
              <Text className={styles.heroBtnText}>{PRACTICE_DATA.hero.action}</Text>
            </View>
          </View>
        </View>

        {/* 练习方式 */}
        <View className={styles.block}>
          <View className={`${ds.section} ${styles.blockHead}`}>
            <Text className={ds.sectionTitle}>{PRACTICE_DATA.modeHeader.title}</Text>
          </View>
          <View className={styles.modeList}>
            {PRACTICE_DATA.modes.map((mode) => (
              <View key={mode.title} className={styles.modeCard} onClick={() => toast(`${mode.title} · ${mode.subtitle}`)}>
                <View className={ds.iconTile}>
                  <Icon name={mode.icon} className={styles.modeIcon} />
                </View>
                <View className={styles.modeText}>
                  <Text className={styles.modeTitle}>{mode.title}</Text>
                  <Text className={styles.modeSub}>{mode.subtitle}</Text>
                </View>
                <View className={styles.modeBadge}>
                  <Text className={styles.modeBadgeText}>{mode.badge}</Text>
                </View>
                <Icon name='chevronright.svg' className={styles.modeArrow} />
              </View>
            ))}
          </View>
        </View>

        {/* 今日练习目标 */}
        <View className={styles.block}>
          <View className={`${ds.section} ${styles.blockHead}`}>
            <Text className={ds.sectionTitle}>{PRACTICE_DATA.goalHeader.title}</Text>
            <View className={ds.sectionAction} onClick={() => toast('调整练习计划')}>
              <Text>{PRACTICE_DATA.goalHeader.action}</Text>
              <Icon name='chevronright.svg' className={ds.chevron} />
            </View>
          </View>
          <View className={styles.goalCard}>
            <View className={styles.goalTop}>
              <View className={styles.goalValueRow}>
                <Text className={styles.goalDone}>{PRACTICE_DATA.goalDone}</Text>
                <Text className={styles.goalTotal}>{PRACTICE_DATA.goalTotal}</Text>
              </View>
              <Text className={styles.goalRemain}>{PRACTICE_DATA.goalRemain}</Text>
            </View>
            <View className={`${ds.track} ${styles.goalTrack}`}>
              <View className={ds.fill} style={{ width: `${PRACTICE_DATA.goalPercent}%` }} />
            </View>
            <View className={styles.goalRows}>
              {PRACTICE_DATA.goalRows.map((row) => (
                <View key={row.title} className={styles.goalRow}>
                  <Text className={styles.goalRowTitle}>{row.title}</Text>
                  <Text className={styles.goalRowValue}>{row.value}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* 最近练习记录 */}
        <View className={styles.block}>
          <View className={`${ds.section} ${styles.blockHead}`}>
            <Text className={ds.sectionTitle}>{PRACTICE_DATA.recordHeader.title}</Text>
            <View className={ds.sectionAction} onClick={() => goTab('mine')}>
              <Text>{PRACTICE_DATA.recordHeader.action}</Text>
              <Icon name='chevronright.svg' className={ds.chevron} />
            </View>
          </View>
          <View className={styles.recordList}>
            {PRACTICE_DATA.records.map((record, index) => (
              <View
                key={record.title}
                className={`${styles.recordCard}${index === 0 ? ` ${styles.recordGap}` : ''}`}
                onClick={() => toast(`${record.title} · ${record.score}`)}
              >
                <Text className={styles.recordTitle}>{record.title}</Text>
                <Text className={styles.recordScore}>{record.score}</Text>
                <Text className={styles.recordTime}>{record.time}</Text>
              </View>
            ))}
          </View>
        </View>
      </View>

      <TabBar active='practice' />
    </View>
  )
}
