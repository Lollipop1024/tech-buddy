import { Image } from '@tarojs/components'
import type { CSSProperties } from 'react'
import { asset } from '@/assets/icons'
import styles from './design.module.scss'

/** Icon 组件属性 */
export interface IconProps {
  /** 设计稿导出的资源文件名（src/assets/images 下，含扩展名） */
  name: string
  /** 尺寸类：由调用方在 .module.scss 中用 d.r() 定义，保证端上一致 */
  className?: string
  /** 仅需百分比定位时使用的内联样式；不要用内联 px 写死尺寸 */
  style?: CSSProperties
}

/**
 * 设计稿图标统一出口。
 * 为什么不用 CSS background-image：微信小程序 WXSS 不支持本地图片作为背景，
 * 必须走 <Image> 才能同时兼容小程序与 H5。
 * 菜单类图标请使用 ThemeIcon（支持主题/状态切换）；本组件用于非菜单的静态资源。
 * @param props.name - 资源文件名，经 asset() 映射到静态 import 的产物
 * @returns Taro Image 元素，mode 与导出的 background-size:100% 100% 一致
 */
export default function Icon({ name, className = styles.icon, style }: IconProps) {
  return <Image className={className} src={asset(name)} mode='scaleToFill' style={style} />
}
