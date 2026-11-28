/** 响应式知识库 UI 的展示类型：只描述静态展示数据，不含云端领域模型。 */
import type { MenuIconName } from '@/assets/menu-icons'


/** 自绘底部 tab（移动端）/ 顶部导航（桌面端）共用的页面标识 */
export type TabKey = 'home' | 'categories' | 'favorites' | 'mine'

/**
 * 导航高亮状态。
 * null 表示「不属于任何 tab」，用于详情页这类可从多个 tab 进入的阅读页面——
 * 此时不高亮任何一项，避免给出错误的归属暗示。
 */
export type NavActive = TabKey | null

/** 通用「数值 + 说明」统计项 */
export interface DesignStat {
  value: string
  label: string
}

/** 通用「标题 + 右侧说明」服务行 */
export interface DesignServiceRow {
  title: string
  extra: string
  /** 菜单图标语义名（ThemeIcon 消费，按主题/模式自动着色） */
  icon: MenuIconName
  /** 目标路由；为空时仅展示 */
  url?: string
}

/** 首页专题快捷入口 */
export interface DesignQuickEntry {
  title: string
  subtitle: string
  icon: string
  /** 分类 ID，点击后进入分类详情 */
  categoryId?: string
}
