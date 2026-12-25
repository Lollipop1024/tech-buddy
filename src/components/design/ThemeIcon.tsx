/**
 * 主题感知图标：统一菜单/状态图标的显示出口。
 *
 * 微信小程序中 SVG 的 currentColor 不继承页面 CSS，因此图标按主题预生成着色变体；
 * 本组件订阅主题 store，自动选出当前主题/模式/状态对应的资源。
 * 尺寸由 size prop 统一控制（单位 px，样式表只负责定位），保证各页面一致。
 */
import { Image } from '@tarojs/components'
import type { CSSProperties } from 'react'
import { directionIcon, menuIcon } from '@/assets/menu-icons'
import type { IconState, MenuIconName } from '@/assets/menu-icons'
import { useThemeStore } from '@/store/useThemeStore'
import type { DirectionId } from '@/types/knowledge'

/** 图标尺寸规范（px）：全站只用这四档，避免散落写死 */
export const ICON_SIZES = {
  sm: 18, // 菜单行 / 设置行
  md: 22, // 底部 tab / 方向卡
  lg: 28, // 品牌标识
  xl: 32 // 空状态 / 错误态
} as const

export type IconSize = keyof typeof ICON_SIZES

/** 主题图标属性 */
export interface ThemeIconProps {
  /** 菜单/状态图标语义名（与 direction 二选一） */
  name?: MenuIconName
  /** 方向图标语义名（与 name 二选一，优先于 name） */
  direction?: DirectionId
  /** 激活状态：active 取主题主色，inactive 取弱色；方向图标忽略此项 */
  state?: IconState
  /** 尺寸档位：sm=18 / md=22 / lg=28 / xl=32，默认 md */
  size?: IconSize
  /** 尺寸类：由调用方在 .module.scss 中定义（仅用于定位/间距，尺寸由 size 控制） */
  className?: string
  /** 内联样式：仅用于百分比定位 */
  style?: CSSProperties
}

/**
 * 渲染一个主题感知图标。
 * @param props.name - 菜单/状态图标语义名
 * @param props.direction - 方向图标语义名（优先）
 * @param props.state - 选中态/未选中态，默认 inactive
 * @param props.size - 尺寸档位，默认 md
 * @param props.className - 定位类名
 */
export default function ThemeIcon({
  name,
  direction,
  state = 'inactive',
  size = 'md',
  className,
  style
}: ThemeIconProps) {
  const theme = useThemeStore((store) => store.theme)
  // 图标着色也按解析后的实际模式取变体，跟随系统时不会传入 system
  const mode = useThemeStore((store) => store.resolvedMode)

  // 方向图标走方向色变体；其余走菜单态变体。缺省名回退到 bookopen 避免空 src。
  const src = direction
    ? directionIcon(direction, theme, mode)
    : menuIcon(name ?? 'bookopen', theme, mode, state)

  // 尺寸档位 × 全局缩放系数：平板/桌面端随视口轻微放大（app.scss --icon-scale），
  // 用 calc 而非固定 px，保证图标与放大后的字阶、间距同步缩放不脱节。
  const px = ICON_SIZES[size]
  const iconStyle: CSSProperties = {
    width: `calc(${px}px * var(--icon-scale, 1))`,
    height: `calc(${px}px * var(--icon-scale, 1))`,
    ...style
  }

  return <Image className={className} src={src} mode='aspectFit' style={iconStyle} />
}
