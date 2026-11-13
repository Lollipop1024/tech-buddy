import { Image, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useMemo, useState } from 'react'
import { asset } from '@/assets/icons'
import { Icon, SafeAreaTop, TabBar, designStyles as ds } from '@/components/design'
import { useHomeDashboard, usePracticeConfig } from '@/hooks/useAppData'
import { HOME_DATA } from '@/mock/design-data'
import { goTab } from '@/router'
import { useUserStore } from '@/store/user'
import type { TabKey } from '@/types/design'
import styles from './index.module.scss'

// 画布 2:1「首页」：页面配置（自定义导航）见同目录 index.config.ts，
// 状态栏与底部 tabBar 由 components/design 自绘。

/** 轻提示：画布未设计详情页，点击辅助入口给出统一反馈而不改变视觉 */
function toast(title: string): void {
  void Taro.showToast({ title, icon: 'none' })
}

/**
 * 首页（设计稿 Frame21）
 * 结构：白色头部（状态栏 + 招呼/头像 + 搜索/通知）→ 灰底内容区
 * （学习概览 / 快捷入口 / 继续学习 / 面试高频）→ 固定自绘 tabBar。
 *
 * 数据来源：概览、打卡、统计、快捷入口题量、最近练习全部取自
 * useHomeDashboard / usePracticeConfig 的派生视图（docs/data-model.md §7.1），
 * 不再使用 HOME_DATA 中的静态数值；版式与样式保持不动，待 v1.2 视觉定稿后仅换 JSX。
 * 尺寸由 design.scss 的 r() 按 402px 画布换算。
 */
export default function Home() {
  // 「换一批」按画布 3 张推荐卡循环轮转，保持视觉与数据量不变
  const [recommendOffset, setRecommendOffset] = useState(0)
  const recommends = HOME_DATA.recommends.map(
    (_, index) => HOME_DATA.recommends[(index + recommendOffset) % HOME_DATA.recommends.length]
  )
  // 头像：登录后显示微信真实头像，未登录回退到卡通默认（default_avatar.gif）
  const userAvatar = useUserStore((s) => s.profile.avatar)
  const displayAvatar = userAvatar || asset('default_avatar.gif')

  // 真实派生数据：页面只消费、不自行拼接数值，避免与管理台配置脱节（D4/D6）
  const { dashboard } = useHomeDashboard()
  const { config } = usePracticeConfig()
  const view = useMemo(() => {
    const stats = dashboard?.stats
    const last = dashboard?.recentRecords[0]
    return {
      todayDone: String(stats?.todayDone ?? 0),
      todayTotal: `/ ${stats?.todayTotal ?? config.dailyQuizCount} 题`,
      todayPercent: stats?.todayPercent ?? 0,
      checkin: `连续打卡 ${stats?.streakDays ?? 0} 天`,
      stats: [
        { value: String(stats?.totalAnswered ?? 0), label: '累计做题' },
        { value: `${stats?.accuracy ?? 0}%`, label: '正确率' },
        { value: `${stats?.weekTopics ?? 0} 个`, label: '题库方向' }
      ],
      quickSubs: [
        `${config.dailyQuizCount} 道 · 约 ${Math.max(1, Math.round(config.dailyQuizCount * 0.5))} 分钟`,
        `${dashboard?.dueCount ?? 0} 道待复习`,
        HOME_DATA.quickEntries[2].subtitle
      ],
      continueTitle: last?.title ?? '开始今日练习',
      continueMeta: last
        ? `上次练习 ${last.time} · 得分 ${last.score} 分`
        : '完成一组练习后显示',
      continuePercent: last?.score ?? 0,
      // 方向掌握度：按一级分类顺序取前 3 张卡，替换设计稿静态百分比
      masteryPercents: (dashboard?.mastery ?? []).slice(0, 3).map((m) => m.percent)
    }
  }, [dashboard, config.dailyQuizCount])

  /** 快捷入口跳转；无目标时仅轻提示 */
  const onQuickEntry = (target?: TabKey) => {
    if (target) goTab(target)
    else toast('功能开发中')
  }

  return (
    <View className={`${ds.page} ${styles.page}`}>
      {/* ===== 白色头部 ===== */}
      <View className={styles.header}>
        <SafeAreaTop />
        <View className={styles.titleRow}>
          <View className={styles.titleLeft} onClick={() => goTab('mine')}>
            <Image className={styles.avatar} src={displayAvatar} mode='aspectFill' />
            <View className={styles.greetingBox}>
              <Text className={styles.greeting}>{HOME_DATA.greeting}</Text>
              <Text className={styles.nickname}>{HOME_DATA.nickname}</Text>
            </View>
          </View>
          <View className={styles.actionRow}>
            <View className={styles.roundBtn} onClick={() => toast('搜索题目')}>
              <Icon name='search0.svg' className={styles.roundIcon} />
            </View>
            <View className={`${styles.roundBtn} ${styles.roundBtnGap}`} onClick={() => toast('暂无新消息')}>
              <Icon name='bell0.svg' className={styles.roundIcon} />
              <Icon name='Ellipse_2_39.svg' className={styles.redDot} />
            </View>
          </View>
        </View>
      </View>

      {/* ===== 内容区 ===== */}
      <View className={styles.content}>
        {/* 学习概览 */}
        <View className={styles.block}>
          <View className={`${ds.section} ${styles.blockHead}`}>
            <Text className={ds.sectionTitle}>{HOME_DATA.overview.title}</Text>
            <View className={ds.sectionAction} onClick={() => goTab('mine')}>
              <Text>{HOME_DATA.overview.action}</Text>
              <Icon name='chevronright.svg' className={ds.chevron} />
            </View>
          </View>
          <View className={styles.overviewCard}>
            <View className={styles.overviewTop}>
              <View className={styles.todayBox}>
                <Text className={styles.todayLabel}>{HOME_DATA.todayLabel}</Text>
                <View className={styles.todayValueRow}>
                  <Text className={styles.todayDone}>{view.todayDone}</Text>
                  <Text className={styles.todayTotal}>{view.todayTotal}</Text>
                </View>
              </View>
              <View className={styles.checkinTag}>
                <Text className={styles.checkinText}>{view.checkin}</Text>
              </View>
            </View>
            <View className={`${ds.track} ${styles.overviewTrack}`}>
              <View className={ds.fill} style={{ width: `${view.todayPercent}%` }} />
            </View>
            <View className={styles.statsRow}>
              {view.stats.map((stat) => (
                <View className={styles.statItem} key={stat.label}>
                  <Text className={styles.statValue}>{stat.value}</Text>
                  <Text className={styles.statLabel}>{stat.label}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* 每日刷题 / 错题本 / 学习报告 */}
        <View className={styles.quickRow}>
          {HOME_DATA.quickEntries.map((entry, index) => (
            <View
              key={entry.title}
              className={`${styles.quickCard}${index < HOME_DATA.quickEntries.length - 1 ? ` ${styles.quickGap}` : ''}`}
              onClick={() => onQuickEntry(entry.target)}
            >
              <View className={styles.quickIconBox}>
                <Icon name={entry.icon} className={styles.quickIcon} />
              </View>
              <Text className={styles.quickTitle}>{entry.title}</Text>
              <Text className={styles.quickSub}>{view.quickSubs[index]}</Text>
            </View>
          ))}
        </View>

        {/* 继续学习 */}
        <View className={styles.block}>
          <View className={`${ds.section} ${styles.blockHead}`}>
            <Text className={ds.sectionTitle}>{HOME_DATA.continueHeader.title}</Text>
            <View className={ds.sectionAction} onClick={() => goTab('bank')}>
              <Text>{HOME_DATA.continueHeader.action}</Text>
              <Icon name='chevronright.svg' className={ds.chevron} />
            </View>
          </View>
          <View className={styles.continueCard} onClick={() => goTab('practice')}>
            <Image className={styles.cover} src={asset(HOME_DATA.continueCover)} mode='aspectFill' />
            <View className={styles.continueInfo}>
              <View className={styles.continueTop}>
                <View className={styles.continueText}>
                  <Text className={styles.continueTitle}>{view.continueTitle}</Text>
                  <Text className={styles.continueMeta}>{view.continueMeta}</Text>
                </View>
                <View className={styles.playBtn}>
                  <Icon name='play0.svg' className={styles.playIcon} />
                </View>
              </View>
              <View className={styles.continueTrack}>
                <View className={styles.continueFill} style={{ width: `${view.continuePercent}%` }} />
              </View>
            </View>
          </View>
        </View>

        {/* 面试高频 */}
        <View className={styles.block}>
          <View className={`${ds.section} ${styles.blockHead}`}>
            <Text className={ds.sectionTitle}>{HOME_DATA.recommendHeader.title}</Text>
            <View
              className={ds.sectionAction}
              onClick={() => setRecommendOffset((prev) => (prev + 1) % HOME_DATA.recommends.length)}
            >
              <Text>{HOME_DATA.recommendHeader.action}</Text>
              <Icon name='chevronright.svg' className={ds.chevron} />
            </View>
          </View>
          <View className={styles.recommendList}>
            {recommends.map((item, index) => {
              const percent = view.masteryPercents[index] ?? 0
              return (
                <View key={item.title} className={styles.recommendCard} onClick={() => goTab('practice')}>
                  <View className={`${styles.recommendBar} ${item.tone === 'green' ? styles.barGreen : ''}`} />
                  <View className={styles.recommendInfo}>
                    <Text className={styles.recommendTitle}>{item.title}</Text>
                    <View className={styles.recommendMetaRow}>
                      <Text className={styles.recommendMeta}>{item.meta}</Text>
                      <Text className={styles.recommendPercent}>{percent}%</Text>
                    </View>
                    <View className={styles.recommendTrack}>
                      <View
                        className={`${styles.recommendFill} ${item.tone === 'green' ? styles.fillGreen : ''}`}
                        style={{ width: `${percent}%` }}
                      />
                    </View>
                  </View>
                </View>
              )
            })}
          </View>
        </View>
      </View>

      <TabBar active='home' />
    </View>
  )
}
