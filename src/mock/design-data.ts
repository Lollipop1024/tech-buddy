/**
 * 静态展示文案：只保留与内容无关的 UI 文案（Tab 标签、我的页服务行）。
 * 题库分类与条目一律来自 knowledge-catalog.json，禁止在此复制内容数据。
 */
import type { DesignServiceRow, TabKey } from '@/types/design'

/** Tab 标识顺序，与 app.config.ts 注册顺序一致 */
export const TAB_KEYS: readonly TabKey[] = ['home', 'categories', 'favorites', 'mine']

/** Tab 文案，顺序与 TabKey / TabBar 保持一致 */
export const TAB_LABELS = ['首页', '专题', '收藏', '我的'] as const

/** 我的页服务入口：图标统一走 ThemeIcon 语义名，按主题/模式自动着色 */
export const MINE_SERVICES: DesignServiceRow[] = [
  { title: '我的收藏', extra: '', icon: 'bookmark', url: '/pages/favorites/index' },
  { title: '阅读历史', extra: '', icon: 'history', url: '/pages/favorites/index?tab=history' },
  { title: '专题索引', extra: '', icon: 'bookopen', url: '/pages/categories/index' },
  { title: '内容管理台', extra: '管理员', icon: 'grid', url: '/pages/admin/home/index' },
  { title: '帮助与反馈', extra: '', icon: 'circlehelp', url: '/pages/help/index' }
]
