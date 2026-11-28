/**
 * Pixso 设计稿图片资源索引（由 scripts 一次性生成，勿手工改动）。
 * 为什么不用 import：Taro 4.3.2 的 taro:vite-assets 在 Windows 上会把
 * 绝对路径当作 asset fileName，导致小程序构建报错；故由 config/index.ts 的
 * copy.patterns 将图片原样复制到产物 /assets/images/，运行时直接拼路径。
 * 该写法同时兼容小程序（包内绝对路径）与 H5（站点根路径）。
 */

/** 文件名 → 产物内资源路径（只读映射） */
export const ASSETS: Readonly<Record<string, string>> = {
  'signal.svg': '/assets/images/signal.svg',
  'default_avatar.gif': '/assets/images/default_avatar.gif',
  'wifi.svg': '/assets/images/wifi.svg',
  'Vector_2_543.svg': '/assets/images/Vector_2_543.svg',
  'Vector_2_544.svg': '/assets/images/Vector_2_544.svg',
  'Vector_2_545.svg': '/assets/images/Vector_2_545.svg',
  'Vector_2_546.svg': '/assets/images/Vector_2_546.svg',
  'home.svg': '/assets/images/home.svg',
  'home2.svg': '/assets/images/home2.svg',
  'pencilline.svg': '/assets/images/pencilline.svg',
  'pencilline1.svg': '/assets/images/pencilline1.svg',
  'Vector_2_177.svg': '/assets/images/Vector_2_177.svg',
  'Vector_2_178.svg': '/assets/images/Vector_2_178.svg',
  'Vector_2_515.svg': '/assets/images/Vector_2_515.svg',
  'Vector_2_516.svg': '/assets/images/Vector_2_516.svg',
  'circleuser0.svg': '/assets/images/circleuser0.svg',
  'circleuser.svg': '/assets/images/circleuser.svg',
  'search0.svg': '/assets/images/search0.svg',
  'bell0.svg': '/assets/images/bell0.svg',
  'Ellipse_2_39.svg': '/assets/images/Ellipse_2_39.svg',
  'filequestion.svg': '/assets/images/filequestion.svg',
  'layers.svg': '/assets/images/layers.svg',
  'chartcolumn.svg': '/assets/images/chartcolumn.svg',
  'play0.svg': '/assets/images/play0.svg',
  'clock.svg': '/assets/images/clock.svg',
  'play.svg': '/assets/images/play.svg',
  'zap.svg': '/assets/images/zap.svg',
  'timer.svg': '/assets/images/timer.svg',
  'repeat.svg': '/assets/images/repeat.svg',
  'filter.svg': '/assets/images/filter.svg',
  'search.svg': '/assets/images/search.svg',
  'bookopen.svg': '/assets/images/bookopen.svg',
  'listchecks.svg': '/assets/images/listchecks.svg',
  'star.svg': '/assets/images/star.svg',
  'circlealert.svg': '/assets/images/circlealert.svg',
  'arrowdownup.svg': '/assets/images/arrowdownup.svg',
  'trendingup.svg': '/assets/images/trendingup.svg',
  'flame.svg': '/assets/images/flame.svg',
  'target.svg': '/assets/images/target.svg',
  'award.svg': '/assets/images/award.svg',
  'medal.svg': '/assets/images/medal.svg',
  'bookmark.svg': '/assets/images/bookmark.svg',
  'history.svg': '/assets/images/history.svg',
  'bell.svg': '/assets/images/bell.svg',
  'settings.svg': '/assets/images/settings.svg',
  'circlehelp.svg': '/assets/images/circlehelp.svg',
  'grid.svg': '/assets/images/grid.svg',
  'upload.svg': '/assets/images/upload.svg',
  'chevronright.svg': '/assets/images/chevronright.svg',
}

/**
 * 按文件名取图片路径
 * @param name - src/assets/images 下的文件名（含扩展名）
 * @returns 产物内的绝对路径；未登记时返回空串并输出 warn
 */
export function asset(name: string): string {
  const src = ASSETS[name]
  if (!src) {
    // 资源缺失属可恢复异常：保留 warn 便于定位（AGENTS.md §8 日志分级）
    // eslint-disable-next-line no-console
    console.warn(`[design] 未登记的图片资源: ${name}`)
    return ''
  }
  return src
}
