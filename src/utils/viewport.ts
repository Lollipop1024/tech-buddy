/**
 * 视口断点纯逻辑（无运行时依赖，供 Hook 与契约测试共用）。
 *
 * 为什么不能只靠 CSS `@media (min-width: 1024px)`：真机（尤其安卓/鸿蒙平板与部分 iPad
 * 横屏）WebView 的 CSS 视口宽度与 `windowWidth` 不一致，横屏时常按 768px 等基准计算，
 * 导致纯媒体查询永不命中、一直停留在手机单栏布局。改用 JS 读取 `windowWidth` 并在
 * 页面级根节点挂 `.vp-wide` / `.vp-medium`，由 `:global(.vp-wide) &` 后代选择器驱动
 * 桌面布局，可保证真机与 PC 表现一致；`@media` 仅保留作 H5 与 CSS 兜底。
 *
 * 断点数值须与 `src/styles/responsive.scss` 的 mixin 保持一致。
 */

/**
 * 宽屏断点阈值（px）：取 960 卡在「手机横屏 ≤932」与「平板横屏 ≥1000」之间。
 * iPad 横屏（mini 1024 / Air 1180 / Pro 1194+）、安卓/鸿蒙平板横屏（如 KJR-W09 = 1000）
 * 与 PC 微信宽窗口均可命中；手机横屏（通常 ≤932）与平板竖屏（600~834）仍走移动布局。
 * 须与 src/styles/responsive.scss 的 bp-wide 断点保持一致。
 */
export const WIDE_MIN_WIDTH = 960
/** 中等屏断点阈值（px），与 responsive.scss 的 640px 断点对应 */
export const MEDIUM_MIN_WIDTH = 640

/**
 * 由真实显示区域宽度推导根容器响应式 class。
 *
 * 返回的 class 为累进式：宽屏同时带 `vp-medium vp-wide`，保证 `medium` 断点
 * 的样式在宽屏下同样生效；窄屏返回 `vp-narrow` 作为可观测标记。
 *
 * @param width - 显示区域逻辑宽度（px），非法值按窄屏处理
 * @returns `vp-medium vp-wide`（≥1024）/ `vp-medium`（≥640）/ `vp-narrow`（其余）
 */
export function resolveViewportClass(width: number): string {
  if (!Number.isFinite(width) || width < MEDIUM_MIN_WIDTH) return 'vp-narrow'
  if (width < WIDE_MIN_WIDTH) return 'vp-medium'
  return 'vp-medium vp-wide'
}

/** 判定为「分屏/主从压缩」的窗口宽度占屏幕宽度比例阈值（低于此值说明小程序只占屏幕一部分） */
export const SPLIT_RATIO_THRESHOLD = 0.85

/** 真机诊断原始输入（设备型号/平台 + 窗口与屏幕尺寸） */
export interface ViewportDiagnosticsInput {
  model: string
  platform: string
  windowWidth: number
  windowHeight: number
  screenWidth: number
  screenHeight: number
}

/** 归一化后的诊断信息：附带宽度占比、是否处于分屏压缩、当前命中的响应式 class */
export interface ViewportDiagnostics extends ViewportDiagnosticsInput {
  /** 小程序可用宽度占屏幕宽度的比例（保留两位小数），screenWidth 未知时为 0 */
  widthRatio: number
  /** 是否疑似处于分屏/主从压缩（0 < widthRatio < SPLIT_RATIO_THRESHOLD） */
  isSplit: boolean
  /** 当前 windowWidth 命中的响应式 class */
  viewportClass: string
}

/**
 * 构造真机视口诊断信息，用于定位「平板横屏未命中桌面布局」究竟是宽度不足还是判定失效。
 * 只聚合设备型号/平台与尺寸，不含任何用户隐私，可在真机调试 vConsole 中查看。
 *
 * @param input - 设备与窗口/屏幕原始尺寸，缺失数值按 0 处理
 * @returns 归一化诊断对象，含 widthRatio / isSplit / viewportClass
 */
export function buildViewportDiagnostics(input: ViewportDiagnosticsInput): ViewportDiagnostics {
  const widthRatio = input.screenWidth > 0 ? input.windowWidth / input.screenWidth : 0
  return {
    ...input,
    widthRatio: Number(widthRatio.toFixed(2)),
    isSplit: widthRatio > 0 && widthRatio < SPLIT_RATIO_THRESHOLD,
    viewportClass: resolveViewportClass(input.windowWidth)
  }
}

/** 桌面导航内容区最大宽度（与 AppShell.module.scss 的 .desktopInner 保持一致） */
export const DESKTOP_INNER_MAX_WIDTH = 1180
/** 桌面导航右侧默认内边距（与 .desktopInner 的 padding: 0 24px 保持一致） */
export const DESKTOP_INNER_BASE_PADDING = 24
/** 胶囊按钮与搜索框之间的最小呼吸间距（px） */
export const CAPSULE_GAP = 8
/** 胶囊避让右内边距上限，防止异常胶囊坐标把内容区挤没 */
export const CAPSULE_MAX_INSET = 160

/**
 * 计算桌面导航右侧需要预留的胶囊避让内边距（px）。
 *
 * 为什么需要：横屏时微信右上角胶囊（三点菜单 + 关闭按钮）悬浮在页面之上，
 * 桌面导航 `.desktopInner` 的搜索框贴在内容区右缘；当窗口较窄（如安卓平板横屏 1000px）
 * 或内容区右缘越过胶囊左缘时，搜索框会被胶囊遮挡。根据胶囊矩形左缘反推所需右内边距，
 * 让搜索框右缘停在 `capsuleLeft - CAPSULE_GAP` 左侧，确保完整可见。
 *
 * 内容区居中后右缘坐标为 `(windowWidth + min(windowWidth, 1180)) / 2`，
 * 仅当该右缘超过胶囊左缘时才需要额外留白；宽屏 PC 下内容区居中天然避开胶囊，保持默认 24px。
 *
 * @param windowWidth - 显示区域逻辑宽度（px）
 * @param capsuleLeft - 胶囊矩形左缘 x 坐标（px）；<=0 或非法表示不可测，按默认内边距处理
 * @returns 应设置的 `.desktopInner` 右内边距（px），范围 [24, 160]
 */
export function resolveCapsuleRightPadding(windowWidth: number, capsuleLeft: number): number {
  const base = DESKTOP_INNER_BASE_PADDING
  if (!Number.isFinite(windowWidth) || windowWidth <= 0) return base
  if (!Number.isFinite(capsuleLeft) || capsuleLeft <= 0) return base
  const innerWidth = Math.min(windowWidth, DESKTOP_INNER_MAX_WIDTH)
  const innerRight = (windowWidth + innerWidth) / 2
  const required = Math.ceil(innerRight - capsuleLeft + CAPSULE_GAP)
  return Math.max(base, Math.min(required, CAPSULE_MAX_INSET))
}
