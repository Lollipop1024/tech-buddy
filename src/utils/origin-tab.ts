/**
 * 来源 tab 推断（纯逻辑，供详情页高亮其进入时所在的 tab）。
 *
 * 为什么需要：详情页可从首页、专题、收藏等多个入口进入，是跨 tab 的阅读页。
 * 以往刻意不高亮任何 tab，但用户无法判断「自己是从哪个 tab 进来的」。
 * 改为按页面栈中最近的 tab 页推断来源 tab 并高亮：
 * - 进入详情页时高亮来源 tab，切换 tab 时由各 tab 页自身的 active 正确更新；
 * - 直达/冷启动无来源 tab 页时返回 null，保持无高亮的保守回退。
 */

/**
 * 从页面栈推断来源 tab。
 * 从栈顶向前扫描，返回首个路由命中 tab 路由表的键；无命中返回 null。
 *
 * @param pages - `Taro.getCurrentPages()` 返回的页面栈（含当前页），元素需有 route 字段
 * @param tabRoutes - tab 键到页面路径的映射（如 TAB_ROUTES），路径可带或不带前导斜杠
 * @returns 来源 tab 键；无法确定时返回 null
 */
export function resolveOriginTab<T extends string>(
  pages: ReadonlyArray<{ route?: string }>,
  tabRoutes: Readonly<Record<T, string>>
): T | null {
  // 预先归一化 tab 路径，兼容 '/pages/home/index' 与 getCurrentPages 的 'pages/home/index'。
  const normalized = (Object.entries(tabRoutes) as Array<[T, string]>).map(([key, path]) => [
    key,
    path.startsWith('/') ? path : `/${path}`
  ] as const)
  for (let index = pages.length - 1; index >= 0; index -= 1) {
    const route = pages[index]?.route
    if (!route) continue
    const withSlash = route.startsWith('/') ? route : `/${route}`
    const matched = normalized.find(([, path]) => path === withSlash)
    if (matched) return matched[0]
  }
  return null
}
