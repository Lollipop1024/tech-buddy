/**
 * 微信自定义 tabBar 空壳组件。
 *
 * 为什么需要：wx.switchTab 只能跳转到 app.json 的 tabBar.list 中声明的页面；
 * 不声明 tabBar 就只能靠 wx.reLaunch 切 tab，而 reLaunch 会关闭所有页面并重建目标页，
 * 表现为切换底部 tab 时白屏一闪、骨架屏二次闪烁、滚动位置与输入状态丢失。
 *
 * 声明 tabBar.custom = true 并提供本空壳组件后，既不绘制微信原生底栏
 * （底栏仍由 AppShell 自绘，支持三主题、毛玻璃与响应式断点），
 * 又能用 switchTab 复用已打开的 tab 页面实例，实现无闪烁切页。
 */
import { View } from '@tarojs/components'
import styles from './index.module.scss'

export default function CustomTabBar() {
  return <View className={styles.hidden} />
}
