/**
 * 路由服务层：页面跳转统一收口，避免散落的 Taro.navigateTo。
 * Tab 间切换用 switchTab 复用已打开的 tab 页面实例（配合 app.config.ts 的自定义 tabBar），
 * 避免 reLaunch 销毁重建导致的白屏与骨架屏闪烁；带初始参数的跨页跳转仍用 reLaunch。
 * 详情页用 navigateTo 保留返回栈。
 */
import Taro from '@tarojs/taro'
import { prefetchEntryAnswer } from '@/services/knowledge'
import type { TabKey } from '@/types/design'
import type { DirectionId } from '@/types/knowledge'

/**
 * 安全解码路由 query 参数。
 * 为什么需要：跳转时统一用 encodeURIComponent 编码，但 Taro 在小程序端与 H5 端对
 * useRouter().params 的解码行为不一致——小程序端可能原样保留编码串，导致中文关键词
 * 以 %E7%BA%BF... 形式进入输入框且检索不到内容。本函数最多解码两层，兼容已解码、
 * 单层编码与意外双重编码；非法转义序列按原文返回，不抛异常。
 * @param value - useRouter().params 中的原始值
 * @returns 可直接展示与检索的文本
 */
export function decodeQueryParam(value: string | undefined): string {
  if (typeof value !== 'string' || !value) return ''
  let decoded = value
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (!/%[0-9A-Fa-f]{2}/.test(decoded)) break
    try {
      const next = decodeURIComponent(decoded)
      if (next === decoded) break
      decoded = next
    } catch {
      break
    }
  }
  return decoded
}

/** Tab 页面路径表 */
export const TAB_ROUTES: Readonly<Record<TabKey, string>> = {
  home: '/pages/home/index',
  categories: '/pages/categories/index',
  favorites: '/pages/favorites/index',
  mine: '/pages/mine/index'
}

/**
 * 详情页连续跳转时允许保留的页面栈深度阈值。
 * 为什么需要：小程序页面栈上限为 10 层，超过后 navigateTo 会静默失败
 * （navigateTo:fail），导致「下一篇」连点若干次后彻底无响应。
 * 阈值留出余量（5 层），确保后续跳转始终可用。
 */
const MAX_DETAIL_STACK_DEPTH = 5

/** 详情页连续跳转的计数：由 goEntry 维护，用于判断是否需要替换当前页 */
let detailJumpCount = 0

/**
 * 读取当前页面栈深度；H5 或异常情况下返回 0。
 * @returns 页面栈层数，无法获取时为 0
 */
function getPageStackDepth(): number {
  try {
    const pages = Taro.getCurrentPages()
    return Array.isArray(pages) ? pages.length : 0
  } catch {
    return 0
  }
}

/** tab 切换订阅者：页面复用时底栏据此播放选中项上跳动画 */
type TabSwitchListener = (key: TabKey) => void
const tabSwitchListeners = new Set<TabSwitchListener>()

/**
 * 订阅 tab 切换事件，返回取消订阅函数。
 * 为什么需要：switchTab 复用页面实例，底栏组件不再随切页销毁重建，
 * 因此不能用「挂载时消费待播标记」覆盖已打开 tab 的动画反馈。
 * @param listener - 收到目标 tab 标识的回调
 * @returns 取消订阅函数
 */
export function onTabSwitch(listener: TabSwitchListener): () => void {
  tabSwitchListeners.add(listener)
  return () => {
    tabSwitchListeners.delete(listener)
  }
}

/** 广播 tab 切换，供已挂载的各页面底栏同步选中反馈 */
function emitTabSwitch(key: TabKey): void {
  for (const listener of tabSwitchListeners) listener(key)
}

/**
 * 切换到指定 tab。
 * switchTab 只关闭非 tab 页面并复用已存在的 tab 页面实例，切页无白屏帧；
 * 前提是 app.config.ts 已声明 tabBar（custom: true 由自绘底栏绘制）。
 */
export function goTab(key: TabKey): void {
  emitTabSwitch(key)
  void Taro.switchTab({ url: TAB_ROUTES[key] })
}

/** 前往首页 */
export const goHome = (): void => goTab('home')

/**
 * 返回上一页（用于详情页等自定义导航页面，无微信原生返回箭头）。
 * 页面栈仅有当前页时（如直达/reLaunch 进入）回退到首页，避免调用 navigateBack 静默失败。
 */
export function goBack(): void {
  if (getPageStackDepth() > 1) {
    Taro.navigateBack()
  } else {
    goHome()
  }
}

/**
 * 前往专题索引；可携带方向、关键词、组织方式与聚焦标记，便于首页卡片直达。
 * 无参数时等同切到「专题」tab，走 switchTab 复用页面实例；
 * 带参数时通过 query 透传初始状态，走 reLaunch 保证各端一致。
 * @param directionId - 可选方向 ID，如 backend
 * @param keyword - 可选检索词
 * @param mode - 列表组织方式；首页「最近更新」入口传 updated 直达时间视图
 * @param focusSearch - 是否自动聚焦搜索框；仅首页搜索入口传 true，底栏直达不抢焦点
 */
export function goCategories(
  directionId = '',
  keyword = '',
  mode: 'section' | 'updated' = 'section',
  focusSearch = false
): void {
  const params: string[] = []
  if (directionId) params.push(`direction=${encodeURIComponent(directionId)}`)
  if (keyword) params.push(`keyword=${encodeURIComponent(keyword)}`)
  if (mode === 'updated') params.push('mode=updated')
  // 仅首页搜索入口置 true，专题页据此区分「主动搜索」与「直接点 tab 进入」。
  if (focusSearch) params.push('focus=1')
  const query = params.length > 0 ? `?${params.join('&')}` : ''
  if (!query) {
    goTab('categories')
    return
  }
  void Taro.reLaunch({ url: `/pages/categories/index${query}` })
}

/**
 * 前往收藏与历史；可指定初始 Tab。
 * 无参数时走 switchTab 复用页面实例；带 tab=history 时通过 reLaunch 透传初始视图。
 * @param tab - 默认 favorites；首页「回头看看」入口传 history 直达阅读历史
 */
export function goFavorites(tab: 'favorites' | 'history' = 'favorites'): void {
  if (tab === 'favorites') {
    goTab('favorites')
    return
  }
  void Taro.reLaunch({ url: '/pages/favorites/index?tab=history' })
}

/** 前往我的 */
export const goMine = (): void => goTab('mine')

/** 进入单个专题 */
export const goCategory = (categoryId: string): void => {
  void Taro.navigateTo({ url: `/pages/category/index?id=${encodeURIComponent(categoryId)}` })
}

/**
 * 进入知识点详情。
 * 导航策略：首次进入用 navigateTo，保留「返回到来源列表」的路径；
 * 连续「上一篇 / 下一篇」跳转时改用 redirectTo 替换当前页，避免页面栈无限增长。
 * 小程序页面栈上限为 10 层，超过后 navigateTo 会静默失败，导致导航彻底无响应。
 * @param entryId - 条目 ID
 * @param fromList - 是否从列表/首页进入；为 true 时重置连续跳转计数，
 *   使「返回到来源列表」的路径始终可用
 * @param resumeScrollTop - 需要恢复的滚动位置（px），0 或不传表示从头阅读。
 *   只在用户主动选择「继续上次阅读」时传入，由详情页 useReadingTracker 消费
 * @param directionId - 目标条目所属方向；列表项已知方向时传入，用于并行预取该条正文。
 *   路由 query 仅传 ID 不传正文；预取由服务层按 entryId 缓存复用，详情页 useEntry 命中后无需再次等待云端。
 */
export const goEntry = (
  entryId: string,
  fromList = false,
  resumeScrollTop = 0,
  directionId?: DirectionId
): void => {
  // 跳转前即发即忘预取当前条正文：与详情页目录加载并行，消除「先目录后正文」的串行瀑布。
  // 按条而非按方向预取：整片已超 callFunction 1MB 返回上限，且只预取用户即将阅读的一条更省流量。
  // 只有列表项能可靠提供 directionId；缺省时详情页仍按原逻辑从目录推导方向。
  if (directionId) prefetchEntryAnswer(directionId, entryId)
  const safeScrollTop = Number.isFinite(resumeScrollTop) && resumeScrollTop > 0 ? Math.round(resumeScrollTop) : 0
  const resumeQuery = safeScrollTop > 0 ? `&resume=${safeScrollTop}` : ''
  const directionQuery = directionId ? `&direction=${directionId}` : ''
  const url = `/pages/entry/index?id=${encodeURIComponent(entryId)}${directionQuery}${resumeQuery}`
  if (fromList) {
    detailJumpCount = 0
  }
  const stackDepth = getPageStackDepth()
  const shouldReplace = detailJumpCount >= MAX_DETAIL_STACK_DEPTH || stackDepth >= MAX_DETAIL_STACK_DEPTH + 1
  if (shouldReplace) {
    // 替换当前页：栈深保持不变，连续阅读不会累积层级。
    void Taro.redirectTo({ url })
    return
  }
  detailJumpCount += 1
  void Taro.navigateTo({ url })
}

/** 进入帮助与反馈页（我的页服务入口） */
export const goHelp = (): void => {
  void Taro.navigateTo({ url: '/pages/help/index' })
}

/**
 * 进入登录页（微信授权 / 手机号验证码）。
 * 用 navigateTo 保留来源页面，登录成功后 navigateBack 即可回到原处；
 * 若栈深已达上限导致跳转失败，登录页仍可从「我的」入口再次进入。
 */
export const goLogin = (): void => {
  void Taro.navigateTo({ url: '/pages/login/index' })
}

/** 进入管理台首页 */
export const goAdminHome = (): void => {
  void Taro.navigateTo({ url: '/pages/admin/home/index' })
}

/** 进入管理端反馈管理（查看反馈、标记处理状态） */
export const goAdminFeedback = (): void => {
  void Taro.navigateTo({ url: '/pages/admin/feedback/index' })
}
