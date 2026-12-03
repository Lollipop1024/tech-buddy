// 主题注册表（ui-design-spec.md §3）：3 风格 × 2 模式，均为 CSS 变量取值。
// 视觉基准：《AI Agent 项目面试回答手册》(ai-agent-interview-prep.html) ——
//   · 品牌色：靛蓝 #4F46E5（primary）→ 紫 #7C3AED（accent，同 hero 渐变终点色）
//   · 中性色：Tailwind gray 系（bg #FAFAFA / border #E5E7EB / text #1F2937 / sub #6B7280）
//   · 语义色：success #10B981 / warning(amber) #F59E0B / danger #EF4444
//   · 卡片：白底 + 1px 灰边 + 大圆角（toc 16px / tech-point 20px）+ 极浅阴影
// 新增主题只需在此补充一套取值并在 app.scss 增加对应选择器块，组件层无需改动。

export type ThemeName = 'cartoon' | 'minimal' | 'cool' | 'ocean' | 'sunset' | 'fresh'
/** 解析后的实际模式（用于 CSS 变量取值），只有两种 */
export type ThemeMode = 'light' | 'dark'
/** 用户可设置的三态选项：在 light/dark 之上增加 system（跟随手机系统） */
export type ThemeModeSetting = ThemeMode | 'system'

export interface ThemeVars {
  '--primary': string
  /** 主色实心背景上的文字颜色：深色主色用白字，浅色主色（如护眼夜间）用深色字 */
  '--on-primary': string
  '--primary-soft': string
  '--accent': string
  '--bg': string
  '--surface': string
  '--surface-2': string
  '--border': string
  '--text': string
  '--text-sub': string
  '--text-weak': string
  '--success': string
  '--warning': string
  '--danger': string
  '--checkin': string
  // 语义浅底：状态标签 / 提示底色，随明暗调整保证对比度
  '--success-soft': string
  '--warning-soft': string
  '--danger-soft': string
  // 首页 Hero 渐变：每套风格独立主色渐变，随明暗加深/提亮，标题与主题风格匹配
  '--hero-gradient': string
  '--radius': string
  '--radius-lg': string
  '--shadow': string
  '--font-family': string
  // 四方向品牌色：主色 + 浅底，首页方向卡片 / 专题页按 direction.id 取色
  '--dir-frontend': string
  '--dir-frontend-soft': string
  '--dir-backend': string
  '--dir-backend-soft': string
  '--dir-ai': string
  '--dir-ai-soft': string
  '--dir-scenario': string
  '--dir-scenario-soft': string
}

// 字体栈与参考手册一致：系统字体优先，补充 Segoe UI / Hiragino 覆盖 Win 与 macOS。
const baseFont =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", system-ui, sans-serif'

// 卡通主题（默认）：完整对齐参考手册的靛蓝 + 琥珀 + 大圆角卡片体系。
const cartoonLight: ThemeVars = {
  '--primary': '#4F46E5',
  '--on-primary': '#FFFFFF',
  '--primary-soft': '#EEF2FF',
  '--accent': '#7C3AED',
  '--bg': '#FAFAFA',
  '--surface': '#FFFFFF',
  '--surface-2': '#F9FAFB',
  '--border': '#E5E7EB',
  '--text': '#1F2937',
  '--text-sub': '#6B7280',
  // 弱文字需在 surface/bg/surface-2 三种浅底上都达到 4.5:1，gray-400 仅 2.54:1
  '--text-weak': '#6B7380',
  '--success': '#10B981',
  '--warning': '#F59E0B',
  '--danger': '#EF4444',
  '--checkin': '#10B981',
  '--success-soft': '#D1FAE5',
  '--warning-soft': '#FEF3C7',
  '--danger-soft': '#FEE2E2',
  '--hero-gradient': 'linear-gradient(135deg, #4F46E5 0%, #7C3AED 100%)',
  '--radius': '32rpx',
  '--radius-lg': '40rpx',
  '--shadow': '0 4rpx 24rpx rgba(31,41,55,0.06)',
  '--font-family': baseFont,
  // 方向色与手册语义色一一对应：前端=靛蓝主色、后端=success 绿、AI=渐变紫、场景=amber 琥珀
  '--dir-frontend': '#4F46E5',
  '--dir-frontend-soft': '#EEF2FF',
  '--dir-backend': '#10B981',
  '--dir-backend-soft': '#D1FAE5',
  '--dir-ai': '#7C3AED',
  '--dir-ai-soft': '#EDE9FE',
  '--dir-scenario': '#F59E0B',
  '--dir-scenario-soft': '#FEF3C7'
}

const cartoonDark: ThemeVars = {
  '--primary': '#818CF8',
  // 夜间主色是浅靛紫，白字仅 2.98:1；改用深墨蓝字保证实心按钮/表头可读
  '--on-primary': '#151A33',
  '--primary-soft': '#26295B',
  '--accent': '#A78BFA',
  '--bg': '#0F1222',
  '--surface': '#171A2E',
  '--surface-2': '#1F2340',
  '--border': '#2C3050',
  '--text': '#E8EAF6',
  '--text-sub': '#9AA3C0',
  '--text-weak': '#8A93B0',
  '--success': '#34D399',
  '--warning': '#FBBF24',
  '--danger': '#F87171',
  '--checkin': '#34D399',
  '--success-soft': '#0F2E26',
  '--warning-soft': '#33270E',
  '--danger-soft': '#450A0A',
  '--hero-gradient': 'linear-gradient(135deg, #4338CA 0%, #6D28D9 100%)',
  '--radius': '32rpx',
  '--radius-lg': '40rpx',
  '--shadow': '0 8rpx 24rpx rgba(0,0,0,0.30)',
  '--font-family': baseFont,
  // 暗色方向色：提亮主色保证对比度，浅底换为深色同色系底
  '--dir-frontend': '#818CF8',
  '--dir-frontend-soft': '#26295B',
  '--dir-backend': '#34D399',
  '--dir-backend-soft': '#0F2E26',
  '--dir-ai': '#A78BFA',
  '--dir-ai-soft': '#2A2350',
  '--dir-scenario': '#FBBF24',
  '--dir-scenario-soft': '#33270E'
}

// 护眼主题：低蓝光豆绿系 —— 柔和深绿主色 + 淡绿页面底 + 紧凑圆角。
// 不用纯黑或高对比冷灰：长时间阅读时减少蓝光刺激，与默认靛蓝、品红两套一眼可辨。
const minimalLight: ThemeVars = {
  '--primary': '#2F6F5E',
  '--on-primary': '#FFFFFF',
  '--primary-soft': '#E6F2ED',
  '--accent': '#4A8F78',
  '--bg': '#F2F7F4',
  '--surface': '#FFFFFF',
  '--surface-2': '#F7FAF8',
  '--border': '#DCE9E2',
  '--text': '#1F332B',
  '--text-sub': '#5A7268',
  // 浅豆绿弱文字在三种浅底上均 ≥4.5:1，保留色相但不牺牲可读性
  '--text-weak': '#5F756A',
  '--success': '#059669',
  '--warning': '#B45309',
  '--danger': '#DC2626',
  '--checkin': '#059669',
  '--success-soft': '#D1FAE5',
  '--warning-soft': '#FEF3C7',
  '--danger-soft': '#FEE2E2',
  '--hero-gradient': 'linear-gradient(135deg, #2F6F5E 0%, #4A8F78 100%)',
  '--radius': '16rpx',
  '--radius-lg': '24rpx',
  '--shadow': '0 2rpx 8rpx rgba(47,111,94,0.08)',
  '--font-family': baseFont,
  // 方向色保持语义映射（前端豆绿 / 后端绿 / AI 紫 / 场景琥珀），与护眼绿系协调
  '--dir-frontend': '#2F6F5E',
  '--dir-frontend-soft': '#E6F2ED',
  '--dir-backend': '#059669',
  '--dir-backend-soft': '#D1FAE5',
  '--dir-ai': '#7C3AED',
  '--dir-ai-soft': '#EDE9FE',
  '--dir-scenario': '#B45309',
  '--dir-scenario-soft': '#FEF3C7'
}

const minimalDark: ThemeVars = {
  '--primary': '#7FC4A8',
  // 护眼夜间主色是浅绿，白字对比不足；改用深墨绿字保证实心按钮/表头可读
  '--on-primary': '#121C17',
  '--primary-soft': '#1E332B',
  '--accent': '#A8D8C4',
  '--bg': '#121C17',
  '--surface': '#1A2821',
  '--surface-2': '#22342B',
  '--border': '#2E4639',
  '--text': '#E8F2EC',
  '--text-sub': '#A8BDAF',
  // 次级面比卡片面更亮，弱文字需提亮到 4.8:1 才不会被背景吃掉
  '--text-weak': '#89A294',
  '--success': '#34D399',
  '--warning': '#FBBF24',
  '--danger': '#F87171',
  '--checkin': '#34D399',
  '--success-soft': '#0F2E26',
  '--warning-soft': '#33270E',
  '--danger-soft': '#450A0A',
  '--hero-gradient': 'linear-gradient(135deg, #1E3A2F 0%, #2F6F5E 100%)',
  '--radius': '16rpx',
  '--radius-lg': '24rpx',
  '--shadow': '0 4rpx 16rpx rgba(0,0,0,0.25)',
  '--font-family': baseFont,
  // 夜间同样避开纯黑：底色带绿相，主色提亮为柔和浅绿
  '--dir-frontend': '#7FC4A8',
  '--dir-frontend-soft': '#1E332B',
  '--dir-backend': '#34D399',
  '--dir-backend-soft': '#0F2E26',
  '--dir-ai': '#A78BFA',
  '--dir-ai-soft': '#2A2350',
  '--dir-scenario': '#FBBF24',
  '--dir-scenario-soft': '#33270E'
}

// 酷炫主题：品红→紫渐变系 —— 品红主色 + 淡紫页面底 + 大圆角，与默认靛蓝形成强对比。
const coolLight: ThemeVars = {
  '--primary': '#C026D3',
  '--on-primary': '#FFFFFF',
  '--primary-soft': '#FAE8FF',
  '--accent': '#7C3AED',
  '--bg': '#FBF7FF',
  '--surface': '#FFFFFF',
  '--surface-2': '#F8F3FE',
  '--border': '#E9DFF7',
  '--text': '#2A1A3A',
  '--text-sub': '#6B5B85',
  // 浅紫弱文字在三种浅底上均 ≥4.5:1，避免淡紫底上出现灰-on-灰
  '--text-weak': '#75678F',
  '--success': '#10B981',
  '--warning': '#F59E0B',
  '--danger': '#EF4444',
  '--checkin': '#10B981',
  '--success-soft': '#D1FAE5',
  '--warning-soft': '#FEF3C7',
  '--danger-soft': '#FEE2E2',
  '--hero-gradient': 'linear-gradient(135deg, #C026D3 0%, #7C3AED 100%)',
  '--radius': '24rpx',
  '--radius-lg': '36rpx',
  '--shadow': '0 4rpx 28rpx rgba(192,38,211,0.12)',
  '--font-family': baseFont,
  // 方向色：前端改用品红主色与主题呼应，其余保持语义映射
  '--dir-frontend': '#C026D3',
  '--dir-frontend-soft': '#FAE8FF',
  '--dir-backend': '#10B981',
  '--dir-backend-soft': '#D1FAE5',
  '--dir-ai': '#7C3AED',
  '--dir-ai-soft': '#EDE9FE',
  '--dir-scenario': '#F59E0B',
  '--dir-scenario-soft': '#FEF3C7'
}

const coolDark: ThemeVars = {
  '--primary': '#E879F9',
  // 酷炫夜间主色是浅品红，同样改用深色字
  '--on-primary': '#1A1020',
  '--primary-soft': '#3B1D47',
  '--accent': '#A78BFA',
  '--bg': '#130E1C',
  '--surface': '#1D1428',
  '--surface-2': '#271B35',
  '--border': '#382A48',
  '--text': '#F5EAFE',
  '--text-sub': '#B49CC8',
  '--text-weak': '#9A85AC',
  '--success': '#34D399',
  '--warning': '#FBBF24',
  '--danger': '#F87171',
  '--checkin': '#34D399',
  '--success-soft': '#0F2E26',
  '--warning-soft': '#33270E',
  '--danger-soft': '#450A0A',
  '--hero-gradient': 'linear-gradient(135deg, #A21CAF 0%, #6D28D9 100%)',
  '--radius': '24rpx',
  '--radius-lg': '36rpx',
  '--shadow': '0 8rpx 28rpx rgba(0,0,0,0.30)',
  '--font-family': baseFont,
  // 酷炫暗色：方向色与亮色同族，浅底加深与暗色背景融合
  '--dir-frontend': '#E879F9',
  '--dir-frontend-soft': '#3B1D47',
  '--dir-backend': '#34D399',
  '--dir-backend-soft': '#0F2E26',
  '--dir-ai': '#A78BFA',
  '--dir-ai-soft': '#2A2350',
  '--dir-scenario': '#FBBF24',
  '--dir-scenario-soft': '#33270E'
}

// 海洋蓝：专业冷静的青蓝色系，适合长时间专注阅读；中等圆角 + 轻阴影。
const oceanLight: ThemeVars = {
  '--primary': '#0369A1',
  '--on-primary': '#FFFFFF',
  '--primary-soft': '#E0F2FE',
  '--accent': '#0891B2',
  '--bg': '#F0F9FF',
  '--surface': '#FFFFFF',
  '--surface-2': '#F0F9FF',
  '--border': '#BAE6FD',
  '--text': '#0C4A6E',
  '--text-sub': '#075985',
  '--text-weak': '#0369A1',
  '--success': '#059669',
  '--warning': '#D97706',
  '--danger': '#DC2626',
  '--checkin': '#0891B2',
  '--success-soft': '#D1FAE5',
  '--warning-soft': '#FEF3C7',
  '--danger-soft': '#FEE2E2',
  '--hero-gradient': 'linear-gradient(135deg, #0369A1 0%, #0891B2 100%)',
  '--radius': '20rpx',
  '--radius-lg': '28rpx',
  '--shadow': '0 4rpx 20rpx rgba(3,105,161,0.08)',
  '--font-family': baseFont,
  '--dir-frontend': '#0369A1',
  '--dir-frontend-soft': '#E0F2FE',
  '--dir-backend': '#059669',
  '--dir-backend-soft': '#D1FAE5',
  '--dir-ai': '#7C3AED',
  '--dir-ai-soft': '#EDE9FE',
  '--dir-scenario': '#D97706',
  '--dir-scenario-soft': '#FEF3C7'
}

const oceanDark: ThemeVars = {
  '--primary': '#38BDF8',
  // 夜间主色为浅蓝，配深墨蓝字保证实心按钮/表头对比度
  '--on-primary': '#082F49',
  '--primary-soft': '#0C4A6E',
  '--accent': '#22D3EE',
  '--bg': '#082F49',
  '--surface': '#0C4A6E',
  '--surface-2': '#075985',
  '--border': '#155E75',
  '--text': '#E0F2FE',
  '--text-sub': '#BAE6FD',
  '--text-weak': '#7DD3FC',
  '--success': '#34D399',
  '--warning': '#FBBF24',
  '--danger': '#F87171',
  '--checkin': '#22D3EE',
  '--success-soft': '#0F2E26',
  '--warning-soft': '#33270E',
  '--danger-soft': '#450A0A',
  '--hero-gradient': 'linear-gradient(135deg, #0C4A6E 0%, #0369A1 100%)',
  '--radius': '20rpx',
  '--radius-lg': '28rpx',
  '--shadow': '0 8rpx 24rpx rgba(0,0,0,0.30)',
  '--font-family': baseFont,
  '--dir-frontend': '#38BDF8',
  '--dir-frontend-soft': '#0C4A6E',
  '--dir-backend': '#34D399',
  '--dir-backend-soft': '#0F2E26',
  '--dir-ai': '#A78BFA',
  '--dir-ai-soft': '#2A2350',
  '--dir-scenario': '#FBBF24',
  '--dir-scenario-soft': '#33270E'
}

// 暖阳橙：温暖活力的橙琥珀色系，适合轻松浏览；大圆角 + 柔和阴影。
const sunsetLight: ThemeVars = {
  '--primary': '#C2410C',
  '--on-primary': '#FFFFFF',
  '--primary-soft': '#FFEDD5',
  '--accent': '#F59E0B',
  '--bg': '#FFF7ED',
  '--surface': '#FFFFFF',
  '--surface-2': '#FFF7ED',
  '--border': '#FED7AA',
  '--text': '#7C2D12',
  '--text-sub': '#9A3412',
  '--text-weak': '#C2410C',
  '--success': '#16A34A',
  '--warning': '#D97706',
  '--danger': '#DC2626',
  '--checkin': '#F59E0B',
  '--success-soft': '#DCFCE7',
  '--warning-soft': '#FEF3C7',
  '--danger-soft': '#FEE2E2',
  '--hero-gradient': 'linear-gradient(135deg, #C2410C 0%, #F59E0B 100%)',
  '--radius': '28rpx',
  '--radius-lg': '36rpx',
  '--shadow': '0 4rpx 24rpx rgba(194,65,12,0.10)',
  '--font-family': baseFont,
  '--dir-frontend': '#C2410C',
  '--dir-frontend-soft': '#FFEDD5',
  '--dir-backend': '#16A34A',
  '--dir-backend-soft': '#DCFCE7',
  '--dir-ai': '#7C3AED',
  '--dir-ai-soft': '#EDE9FE',
  '--dir-scenario': '#D97706',
  '--dir-scenario-soft': '#FEF3C7'
}

const sunsetDark: ThemeVars = {
  '--primary': '#FB923C',
  // 夜间主色为浅橙，配深棕字保证对比度
  '--on-primary': '#431407',
  '--primary-soft': '#7C2D12',
  '--accent': '#FBBF24',
  '--bg': '#431407',
  '--surface': '#7C2D12',
  '--surface-2': '#9A3412',
  '--border': '#C2410C',
  '--text': '#FFF7ED',
  '--text-sub': '#FFEDD5',
  // 暖阳夜间次级面偏亮，弱文字提亮到 4.98:1，避免时间戳与元信息糊成一片
  '--text-weak': '#FFCBA0',
  '--success': '#34D399',
  '--warning': '#FBBF24',
  '--danger': '#F87171',
  '--checkin': '#FBBF24',
  '--success-soft': '#0F2E26',
  '--warning-soft': '#33270E',
  '--danger-soft': '#450A0A',
  '--hero-gradient': 'linear-gradient(135deg, #7C2D12 0%, #EA580C 100%)',
  '--radius': '28rpx',
  '--radius-lg': '36rpx',
  '--shadow': '0 8rpx 28rpx rgba(0,0,0,0.30)',
  '--font-family': baseFont,
  '--dir-frontend': '#FB923C',
  '--dir-frontend-soft': '#7C2D12',
  '--dir-backend': '#34D399',
  '--dir-backend-soft': '#0F2E26',
  '--dir-ai': '#A78BFA',
  '--dir-ai-soft': '#2A2350',
  '--dir-scenario': '#FBBF24',
  '--dir-scenario-soft': '#33270E'
}

// 小清新：薄荷青绿系，浅底通透、主色沉稳，适合轻松专注；中圆角 + 轻阴影。
const freshLight: ThemeVars = {
  '--primary': '#0F766E',
  '--on-primary': '#FFFFFF',
  '--primary-soft': '#CCFBF1',
  '--accent': '#14B8A6',
  '--bg': '#F0FDFA',
  '--surface': '#FFFFFF',
  '--surface-2': '#F0FDFA',
  '--border': '#99F6E4',
  '--text': '#134E4A',
  '--text-sub': '#115E59',
  '--text-weak': '#0F766E',
  '--success': '#059669',
  '--warning': '#D97706',
  '--danger': '#DC2626',
  '--checkin': '#14B8A6',
  '--success-soft': '#D1FAE5',
  '--warning-soft': '#FEF3C7',
  '--danger-soft': '#FEE2E2',
  '--hero-gradient': 'linear-gradient(135deg, #0F766E 0%, #14B8A6 100%)',
  '--radius': '20rpx',
  '--radius-lg': '28rpx',
  '--shadow': '0 4rpx 20rpx rgba(15,118,110,0.10)',
  '--font-family': baseFont,
  '--dir-frontend': '#0F766E',
  '--dir-frontend-soft': '#CCFBF1',
  '--dir-backend': '#059669',
  '--dir-backend-soft': '#D1FAE5',
  '--dir-ai': '#7C3AED',
  '--dir-ai-soft': '#EDE9FE',
  '--dir-scenario': '#D97706',
  '--dir-scenario-soft': '#FEF3C7'
}

const freshDark: ThemeVars = {
  '--primary': '#2DD4BF',
  // 夜间主色为浅薄荷，配深墨绿字保证对比度
  '--on-primary': '#042F2E',
  '--primary-soft': '#134E4A',
  '--accent': '#5EEAD4',
  '--bg': '#042F2E',
  '--surface': '#134E4A',
  '--surface-2': '#115E59',
  '--border': '#0F766E',
  '--text': '#F0FDFA',
  '--text-sub': '#CCFBF1',
  '--text-weak': '#5EEAD4',
  '--success': '#34D399',
  '--warning': '#FBBF24',
  '--danger': '#F87171',
  '--checkin': '#5EEAD4',
  '--success-soft': '#0F2E26',
  '--warning-soft': '#33270E',
  '--danger-soft': '#450A0A',
  '--hero-gradient': 'linear-gradient(135deg, #134E4A 0%, #0F766E 100%)',
  '--radius': '20rpx',
  '--radius-lg': '28rpx',
  '--shadow': '0 8rpx 24rpx rgba(0,0,0,0.30)',
  '--font-family': baseFont,
  '--dir-frontend': '#2DD4BF',
  '--dir-frontend-soft': '#134E4A',
  '--dir-backend': '#34D399',
  '--dir-backend-soft': '#0F2E26',
  '--dir-ai': '#A78BFA',
  '--dir-ai-soft': '#2A2350',
  '--dir-scenario': '#FBBF24',
  '--dir-scenario-soft': '#33270E'
}

export const themes: Record<ThemeName, Record<ThemeMode, ThemeVars>> = {
  cartoon: { light: cartoonLight, dark: cartoonDark },
  minimal: { light: minimalLight, dark: minimalDark },
  cool: { light: coolLight, dark: coolDark },
  ocean: { light: oceanLight, dark: oceanDark },
  sunset: { light: sunsetLight, dark: sunsetDark },
  fresh: { light: freshLight, dark: freshDark }
}

export const THEME_OPTIONS: { name: ThemeName; label: string }[] = [
  { name: 'cartoon', label: '卡通' },
  { name: 'minimal', label: '护眼' },
  { name: 'cool', label: '酷炫' },
  { name: 'ocean', label: '海洋' },
  { name: 'sunset', label: '暖阳' },
  { name: 'fresh', label: '清新' }
]

/** 主题模式选项：日间 / 夜间 / 跟随系统；默认日间，首次使用不跟随系统 */
export const MODE_OPTIONS: { name: ThemeModeSetting; label: string }[] = [
  { name: 'light', label: '日间' },
  { name: 'dark', label: '夜间' },
  { name: 'system', label: '跟随系统' }
]

/**
 * 把用户设置解析为实际生效模式。
 * @param setting - 用户选择的模式（light/dark/system）
 * @param systemMode - 手机系统当前的深浅模式（light/dark）
 * @returns 实际生效的 CSS 模式；system 时取系统模式，否则与设置一致
 */
export function resolveMode(setting: ThemeModeSetting, systemMode: ThemeMode): ThemeMode {
  return setting === 'system' ? systemMode : setting
}

export function themeClass(name: ThemeName, mode: ThemeMode): string {
  return `theme-${name} ${mode}`
}
