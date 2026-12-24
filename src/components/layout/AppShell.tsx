/**
 * 全站响应式外壳：移动端顶部简头 + 底部自绘 TabBar，桌面端顶部横向导航。
 * 页面只负责内容区，导航与宽度约束统一收敛在此组件（docs/tech-buddy-plan.md §3）。
 */
import { Input, Text, View } from '@tarojs/components'
import { useState } from 'react'
import type { ReactNode } from 'react'
import ThemeIcon from '@/components/design/ThemeIcon'
import { useCapsuleRightInset } from '@/hooks/useCapsuleRightInset'
import { useGlassClass } from '@/hooks/useGlassClass'
import { useThemeClass } from '@/hooks/useThemeClass'
import { useViewportClass } from '@/hooks/useViewportClass'
import { TAB_KEYS, TAB_LABELS } from '@/mock/design-data'
import { goBack, goCategories, goTab } from '@/router'
import type { NavActive } from '@/types/design'
import SafeAreaTop from '@/components/design/SafeAreaTop'
import TabBar from '@/components/design/TabBar'
import styles from './AppShell.module.scss'

/** AppShell 属性 */
export interface AppShellProps {
  /**
   * 当前高亮的导航项，用于桌面导航与移动底栏选中态。
   * 传 null 表示不高亮任何项（详情页等跨 tab 页面使用）。
   */
  active: NavActive
  /** 页面内容 */
  children: ReactNode
  /** 桌面端导航右侧的补充操作（如搜索框），可选 */
  extra?: ReactNode
  /** 是否显示「返回上一页」按钮（详情页等自定义导航页面使用），默认 false */
  showBack?: boolean
}

/**
 * 响应式页面外壳。
 * @param props.active - 当前页面标识（详情页传来源 tab 以高亮归属）
 * @param props.children - 页面主体
 * @param props.extra - 桌面导航右侧操作区
 * @param props.showBack - 是否在头部显示返回按钮
 */
export default function AppShell({ active, children, extra, showBack = false }: AppShellProps) {
  // 桌面端快捷搜索：只在用户确认时跳转，避免输入过程中反复切页。
  const [keyword, setKeyword] = useState('')
  // 主题 class 必须挂在页面级节点：小程序端 App 层的状态更新不会传播到页面，
  // 挂在此处才能由页面自己的 state 驱动 .theme-x.mode 下的 CSS 变量重算。
  const themeClassName = useThemeClass()
  // 毛玻璃 class 同样挂在页面级节点：小程序端 App 层状态更新不会传播到页面，
  // 只有此处随用户开关重渲染，后代导航层与弹窗遮罩的玻璃样式才会同步切换。
  const glassClassName = useGlassClass()
  // 响应式 class 同样挂页面级根节点：真机 CSS 视口宽度与 windowWidth 不一致，
  // 用 JS 实测宽度输出的 vp-wide / vp-medium 兜底驱动桌面布局（详见 useViewportClass）。
  const viewportClassName = useViewportClass()
  // 桌面导航右侧胶囊避让：横屏时右上角胶囊（三点菜单 + 关闭按钮）会遮挡搜索框，
  // 按胶囊矩形动态给 .desktopInner 预留右内边距，保证搜索框完整可见。
  const capsulePaddingRight = useCapsuleRightInset()
  return (
    <View className={`${styles.shell} ${themeClassName} ${glassClassName} ${viewportClassName}`}>
      {/* 桌面导航：>=960px 显示，移动端隐藏 */}
      <View className={styles.desktopHeader}>
        <View
          className={styles.desktopInner}
          style={{ paddingRight: `${capsulePaddingRight}px` }}
        >
          {showBack ? (
            <View className={styles.backButton} onClick={goBack}>
              <ThemeIcon name='arrowleft' state='inactive' size='sm' />
              <Text>返回</Text>
            </View>
          ) : null}
          <View className={styles.brand} onClick={() => goTab('home')}>
            <ThemeIcon name='bookopen' state='active' size='lg' className={styles.brandMark} />
            <View className={styles.brandText}>
              <Text className={styles.brandName}>Tech Buddy</Text>
              <Text className={styles.brandSub}>四方向面试知识库</Text>
            </View>
          </View>
          <View className={styles.nav}>
            {TAB_KEYS.map((key, index) => (
              <View
                key={key}
                className={`${styles.navItem}${key === active ? ` ${styles.navItemActive}` : ''}`}
                onClick={() => goTab(key)}
              >
                <Text>{TAB_LABELS[index]}</Text>
              </View>
            ))}
          </View>
          <View className={styles.headerExtra}>
            {extra ?? (
              <Input
                className={styles.search}
                placeholder='搜索知识点、章节或标签'
                value={keyword}
                confirmType='search'
                onInput={(event) => setKeyword(event.detail.value)}
                onConfirm={() => goCategories('', keyword)}
              />
            )}
          </View>
        </View>
      </View>

      {/* 移动端头部：<640px 显示；自定义导航页面需先预留状态栏与胶囊高度 */}
      <View className={styles.mobileHeader}>
        <SafeAreaTop />
        <View className={styles.mobileHeaderRow}>
          {showBack ? (
            <View className={styles.mobileBackButton} onClick={goBack}>
              <ThemeIcon name='arrowleft' state='inactive' size='sm' />
              <Text>返回</Text>
            </View>
          ) : (
            <View className={styles.mobileBrand} onClick={() => goTab('home')}>
              <ThemeIcon name='bookopen' state='active' size='md' className={styles.mobileMark} />
              <Text className={styles.mobileName}>Tech Buddy</Text>
            </View>
          )}
          {!showBack ? <Text className={styles.mobileSub}>面试知识库</Text> : null}
        </View>
      </View>

      <View className={styles.main}>{children}</View>

      <View className={styles.mobileTabBar}>
        <TabBar active={active} />
      </View>
    </View>
  )
}
