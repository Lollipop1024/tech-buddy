/**
 * 统一菜单图标资源出口（由 scripts/generate-menu-icons.mjs 生成 SVG）。
 *
 * 命名规则：mi-<语义名>-<主题>-<模式>-<状态>.svg
 *   · 语义名：home/bookopen/bookmark/circleuser/history/grid/circlehelp/settings/search/circlealert/source/arrowleft/arrowright/chevronright/chevrondown/plus/x
 *   · 主题：cartoon / minimal / cool / ocean / sand / fresh；模式：light / dark
 *   · 状态：active（主题主色）/ inactive（主题弱色，夜间自动提亮）
 *   · 方向图标：mi-dir-<direction>-<主题>-<模式>.svg（单态，取 --dir-* 色）
 *
 * 为什么走路径拼接而非 asset()：图标按 12 主题模式 × 17 语义 × 2 状态自动生成，
 * 数量多且规则固定，显式登记 ASSETS 反而易漏；产物路径规则与 asset() 一致
 * （images 原样复制到 /assets/images/），小程序与 H5 通用。
 */
import type { DirectionId } from '@/types/knowledge'
import type { ThemeMode, ThemeName } from '@/theme'

/** 菜单/状态图标语义名 */
export type MenuIconName =
  | 'home'
  | 'bookopen'
  | 'bookmark'
  | 'circleuser'
  | 'history'
  | 'grid'
  | 'circlehelp'
  | 'settings'
  | 'search'
  | 'circlealert'
  | 'source'
  | 'arrowleft'
  | 'arrowright'
  | 'chevronright'
  | 'chevrondown'
  | 'plus'
  | 'x'

/** 图标激活状态 */
export type IconState = 'active' | 'inactive'

/** 菜单图标路径：按当前主题/模式/状态拼出资源路径 */
export function menuIcon(
  name: MenuIconName,
  theme: ThemeName,
  mode: ThemeMode,
  state: IconState
): string {
  return `/assets/images/mi-${name}-${theme}-${mode}-${state}.svg`
}

/** 方向图标路径：按当前主题/模式与方向取色 */
export function directionIcon(name: DirectionId, theme: ThemeName, mode: ThemeMode): string {
  return `/assets/images/mi-dir-${name}-${theme}-${mode}.svg`
}
