import { Button, Image, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useEffect, useState } from 'react'
import { asset } from '@/assets/icons'
import { Icon, SafeAreaTop, TabBar, designStyles as ds } from '@/components/design'
import { MINE_DATA } from '@/mock/design-data'
import { goTab } from '@/router'
import { useUserStore } from '@/store/user'
import { uploadAvatar } from '@/services/user'
import EditProfileModal from '@/components/profile/EditProfileModal'
import type { ButtonProps } from '@tarojs/components'
import type { TabKey } from '@/types/design'
import type { UserProfile } from '@/types/profile'
import styles from './index.module.scss'

/** 画布未设计二级页面，辅助入口统一轻提示 */
function toast(title: string): void {
  void Taro.showToast({ title, icon: 'none' })
}

/** 服务行跳转映射：仅画布中语义明确的两项落到对应 tab，其余轻提示 */
const SERVICE_TARGET: Readonly<Record<string, TabKey>> = {
  我的收藏: 'bank',
  练习记录: 'practice'
}

/**
 * chooseAvatar 事件详情：微信会把用户选定的真实头像以临时文件路径返回。
 * 设计稿要求「登录后显示微信头像，未登录用卡通默认」——这里用 button open-type="chooseAvatar"
 * 触发系统头像选择器，拿到的是用户微信真实头像（区别于 getUserProfile 在旧基础库返回的固定灰色头像）。
 * 注意：Taro 4.3.2 的 Button 类型未声明 chooseAvatar 相关属性，这里用 localized cast
 * （as unknown as）满足 strict 模式；运行时 Taro 会把 onChooseAvatar 透传为 bindchooseavatar。
 */
type ChooseAvatarEvent = { detail: { avatarUrl: string } }

/** 「我的」页头像点击触发微信选择头像，将真实头像地址写入全局 store */
function handleChooseAvatar(e: ChooseAvatarEvent): void {
  const url = e.detail.avatarUrl
  if (url) useUserStore.getState().setAvatar(url)
  // 用户取消选择时不会触发该回调，无需额外处理
}

/**
 * 以透传方式把 chooseAvatar 相关属性挂到 Taro Button 上：
 * openType='chooseAvatar' 渲染为微信原生 open-type，onChooseAvatar 透传为 bindchooseavatar。
 * Taro 4.3.2 类型缺失，故整体 as unknown as 收窄，且严格遵守 AGENTS.md §3.1 不引入 any。
 */
const avatarButtonProps = {
  openType: 'chooseAvatar',
  onChooseAvatar: handleChooseAvatar
} as unknown as ButtonProps & { onChooseAvatar?: (e: ChooseAvatarEvent) => void }

/**
 * 我的页（设计稿 Frame2526）
 * 白色头部（状态栏 + 个人资料 + 4 项统计）→ 灰底内容区
 * （学习数据柱状图 / 我的成就徽章 / 更多服务列表）→ 固定 tabBar。
 * 柱状图支持点击切换高亮日，其余入口按语义跳转或轻提示。
 */
export default function Mine() {
  const [activeDay, setActiveDay] = useState<number>(MINE_DATA.weekActiveIndex)
  // 柱高基准（设计稿最高柱 92px）；柱高用百分比表达，避免内联 rpx 的平台差异
  const chartHeight = 92
  // 资料：从全局 store 读取；编辑成功后由 store 更新并本地持久化
  const profile = useUserStore((s) => s.profile)
  const updateProfile = useUserStore((s) => s.updateProfile)
  const [editing, setEditing] = useState(false)
  // 启动即尝试从本地存储恢复上次保存的资料，保证刷新后展示最新结果
  useEffect(() => { useUserStore.getState().hydrateProfile() }, [])
  // 头像：优先展示已保存头像，未设置回退到卡通默认（default_avatar.gif）
  const displayAvatar = profile.avatar || asset('default_avatar.gif')

  /**
   * 保存编辑资料：头像若被重新选择则先上传云存储得到持久 fileID，
   * 再写入 store（store 内部完成本地持久化）；失败向上抛出由弹窗捕获提示。
   * 仅当头像路径变化（即新选本地临时文件）时才上传，避免重复上传既有云文件。
   */
  const handleSaveProfile = async (next: UserProfile): Promise<void> => {
    let avatar = next.avatar
    if (next.avatar && next.avatar !== profile.avatar) {
      avatar = await uploadAvatar(next.avatar)
    }
    updateProfile({ ...next, avatar })
  }

  return (
    <View className={`${ds.page} ${styles.page}`}>
      {/* ===== 白色头部：44 + 18 + 64 + 18 + 37 + 18 = 199 ===== */}
      <View className={styles.header}>
        <SafeAreaTop />
        <View className={styles.profileRow}>
          <Button className={styles.avatarBtn} {...avatarButtonProps}>
            <Image className={styles.avatar} src={displayAvatar} mode='aspectFill' />
          </Button>
          <View className={styles.profileInfo}>
            <View className={styles.nameRow}>
              <Text className={styles.name}>{profile.nickname}</Text>
              <View className={styles.roleTag}>
                <Text className={styles.roleText}>{MINE_DATA.role}</Text>
              </View>
            </View>
            <Text className={styles.profileMeta}>{MINE_DATA.profile}</Text>
          </View>
          <View className={styles.editBtn} onClick={() => setEditing(true)}>
            <Text className={styles.editText}>{MINE_DATA.edit}</Text>
          </View>
        </View>
        <View className={styles.statsRow}>
          {MINE_DATA.stats.map((stat) => (
            <View className={styles.statItem} key={stat.label}>
              <Text className={styles.statValue}>{stat.value}</Text>
              <Text className={styles.statLabel}>{stat.label}</Text>
            </View>
          ))}
        </View>
      </View>

      <View className={styles.content}>
        {/* 学习数据 */}
        <View className={styles.block}>
          <View className={`${ds.section} ${styles.blockHead}`}>
            <Text className={ds.sectionTitle}>{MINE_DATA.dataHeader.title}</Text>
            <View className={ds.sectionAction} onClick={() => toast('本周学习报告')}>
              <Text>{MINE_DATA.dataHeader.action}</Text>
              <Icon name='chevronright.svg' className={ds.chevron} />
            </View>
          </View>
          <View className={styles.dataCard}>
            <View className={styles.dataTop}>
              <Text className={styles.dataLabel}>{MINE_DATA.weekLabel}</Text>
              <View className={styles.growthBox}>
                <Icon name='trendingup.svg' className={styles.growthIcon} />
                <Text className={styles.growthText}>{MINE_DATA.weekGrowth}</Text>
              </View>
            </View>
            <View className={styles.valueRow}>
              <Text className={styles.weekValue}>{MINE_DATA.weekValue}</Text>
              <Text className={styles.weekUnit}>{MINE_DATA.weekUnit}</Text>
            </View>
            <View className={styles.chart}>
              {MINE_DATA.weekBars.map((bar, index) => (
                <View key={MINE_DATA.weekDays[index]} className={styles.chartCol} onClick={() => setActiveDay(index)}>
                  <View className={styles.chartBarWrap}>
                    <View
                      className={`${styles.chartBar}${index === activeDay ? ` ${styles.chartBarActive}` : ''}`}
                      style={{ height: `${(bar / chartHeight) * 100}%` }}
                    />
                  </View>
                  <Text className={styles.chartLabel}>{MINE_DATA.weekDays[index]}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* 我的成就 */}
        <View className={styles.block}>
          <View className={`${ds.section} ${styles.blockHead}`}>
            <Text className={ds.sectionTitle}>{MINE_DATA.badgeHeader.title}</Text>
            <View className={ds.sectionAction} onClick={() => toast('全部徽章')}>
              <Text>{MINE_DATA.badgeHeader.action}</Text>
              <Icon name='chevronright.svg' className={ds.chevron} />
            </View>
          </View>
          <View className={styles.badgeRow}>
            {MINE_DATA.badges.map((badge, index) => (
              <View
                key={badge.title}
                className={`${styles.badgeCard}${index < MINE_DATA.badges.length - 1 ? ` ${styles.badgeGap}` : ''}`}
                onClick={() => toast(badge.title)}
              >
                <View className={`${ds.iconTile} ${ds.iconTileRound}`}>
                  <Icon name={badge.icon} className={styles.badgeIcon} />
                </View>
                <Text className={styles.badgeLabel}>{badge.title}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* 更多服务 */}
        <View className={styles.block}>
          <View className={`${ds.section} ${styles.blockHead}`}>
            <Text className={ds.sectionTitle}>{MINE_DATA.serviceHeader.title}</Text>
          </View>
          <View className={styles.serviceCard}>
            {MINE_DATA.services.map((service, index) => (
              <View
                key={service.title}
                className={styles.serviceRow}
                onClick={() => {
                  // 管理台为独立分包页面，用 navigateTo 跳转（非 tabBar 内切换）
                  if (service.title === '管理台') {
                    void Taro.navigateTo({ url: '/pages/admin/home/index' })
                    return
                  }
                  const target = SERVICE_TARGET[service.title]
                  if (target) goTab(target)
                  else toast(service.title)
                }}
              >
                <Icon name={service.icon} className={styles.serviceIcon} />
                <Text className={styles.serviceTitle}>{service.title}</Text>
                <Text className={styles.serviceExtra}>{service.extra}</Text>
                <Icon name='chevronright.svg' className={styles.serviceArrow} />
                {index < MINE_DATA.services.length - 1 && <View className={styles.serviceDivider} />}
              </View>
            ))}
          </View>
        </View>
      </View>

      <TabBar active='mine' />

      {/* 编辑资料弹窗：查看/编辑状态由 editing 控制；取消不落盘，保存更新 store 并反馈 */}
      <EditProfileModal
        open={editing}
        initial={profile}
        onCancel={() => setEditing(false)}
        onSave={handleSaveProfile}
      />
    </View>
  )
}
