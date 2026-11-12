// 主题注册表（ui-design-spec.md §3）：3 风格 × 2 模式，均为 CSS 变量取值。
// 新增主题只需在此补充一套取值并在 app.scss 增加对应选择器块，组件层无需改动。

export type ThemeName = 'cartoon' | 'minimal' | 'cool'
export type ThemeMode = 'light' | 'dark'

export interface ThemeVars {
  '--primary': string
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
  '--radius': string
  '--radius-lg': string
  '--shadow': string
  '--font-family': string
}

const baseFont = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Helvetica Neue", sans-serif'

const cartoonLight: ThemeVars = {
  '--primary': '#2F6BFF',
  '--primary-soft': '#E8F0FF',
  '--accent': '#4FC3F7',
  '--bg': '#F4F7FE',
  '--surface': '#FFFFFF',
  '--surface-2': '#F0F4FC',
  '--border': '#E6ECF5',
  '--text': '#1A2233',
  '--text-sub': '#5B6779',
  '--text-weak': '#98A2B3',
  '--success': '#34C759',
  '--warning': '#FF9F0A',
  '--danger': '#FF3B30',
  '--checkin': '#34C759',
  '--radius': '32rpx',
  '--radius-lg': '40rpx',
  '--shadow': '0 8rpx 24rpx rgba(47,107,255,0.08)',
  '--font-family': baseFont
}

const cartoonDark: ThemeVars = {
  '--primary': '#4D86FF',
  '--primary-soft': '#1B2740',
  '--accent': '#5BC8F7',
  '--bg': '#0F1422',
  '--surface': '#171E2E',
  '--surface-2': '#1F2839',
  '--border': '#2A3447',
  '--text': '#E8EDF5',
  '--text-sub': '#9AA7BC',
  '--text-weak': '#6B7787',
  '--success': '#3CD169',
  '--warning': '#FFB340',
  '--danger': '#FF5B52',
  '--checkin': '#3CD169',
  '--radius': '32rpx',
  '--radius-lg': '40rpx',
  '--shadow': '0 8rpx 24rpx rgba(0,0,0,0.30)',
  '--font-family': baseFont
}

const minimalLight: ThemeVars = {
  '--primary': '#1989FA',
  '--primary-soft': '#EAF3FF',
  '--accent': '#1989FA',
  '--bg': '#F5F6F8',
  '--surface': '#FFFFFF',
  '--surface-2': '#F0F1F3',
  '--border': '#E9EBEF',
  '--text': '#1F1F1F',
  '--text-sub': '#5A5F66',
  '--text-weak': '#9AA0A8',
  '--success': '#34C759',
  '--warning': '#FF9F0A',
  '--danger': '#FF3B30',
  '--checkin': '#34C759',
  '--radius': '16rpx',
  '--radius-lg': '24rpx',
  '--shadow': '0 4rpx 16rpx rgba(0,0,0,0.04)',
  '--font-family': baseFont
}

const minimalDark: ThemeVars = {
  '--primary': '#3A9BFF',
  '--primary-soft': '#18222E',
  '--accent': '#3A9BFF',
  '--bg': '#0E0F12',
  '--surface': '#17181C',
  '--surface-2': '#1F2024',
  '--border': '#2A2C31',
  '--text': '#ECEDEF',
  '--text-sub': '#9CA1A8',
  '--text-weak': '#6B7078',
  '--success': '#3CD169',
  '--warning': '#FFB340',
  '--danger': '#FF5B52',
  '--checkin': '#3CD169',
  '--radius': '16rpx',
  '--radius-lg': '24rpx',
  '--shadow': '0 4rpx 16rpx rgba(0,0,0,0.30)',
  '--font-family': baseFont
}

const coolLight: ThemeVars = {
  '--primary': '#7C4DFF',
  '--primary-soft': '#ECE7FF',
  '--accent': '#00E5FF',
  '--bg': '#EEF0FF',
  '--surface': '#FFFFFF',
  '--surface-2': '#F1F0FF',
  '--border': '#E2DEFB',
  '--text': '#1A1730',
  '--text-sub': '#5B5680',
  '--text-weak': '#9A95B8',
  '--success': '#2BD9A0',
  '--warning': '#FFB020',
  '--danger': '#FF4D6D',
  '--checkin': '#2BD9A0',
  '--radius': '24rpx',
  '--radius-lg': '36rpx',
  '--shadow': '0 8rpx 28rpx rgba(124,77,255,0.14)',
  '--font-family': baseFont
}

const coolDark: ThemeVars = {
  '--primary': '#9B6BFF',
  '--primary-soft': '#221A3D',
  '--accent': '#00E5FF',
  '--bg': '#0C0A1A',
  '--surface': '#15122A',
  '--surface-2': '#1E1A38',
  '--border': '#2C2750',
  '--text': '#ECEAFF',
  '--text-sub': '#A99FD0',
  '--text-weak': '#6F679A',
  '--success': '#2BD9A0',
  '--warning': '#FFB020',
  '--danger': '#FF4D6D',
  '--checkin': '#2BD9A0',
  '--radius': '24rpx',
  '--radius-lg': '36rpx',
  '--shadow': '0 8rpx 28rpx rgba(124,77,255,0.30)',
  '--font-family': baseFont
}

export const themes: Record<ThemeName, Record<ThemeMode, ThemeVars>> = {
  cartoon: { light: cartoonLight, dark: cartoonDark },
  minimal: { light: minimalLight, dark: minimalDark },
  cool: { light: coolLight, dark: coolDark }
}

export const THEME_OPTIONS: { name: ThemeName; label: string }[] = [
  { name: 'cartoon', label: '卡通' },
  { name: 'minimal', label: '简洁' },
  { name: 'cool', label: '酷炫' }
]

export function themeClass(name: ThemeName, mode: ThemeMode): string {
  return `theme-${name} ${mode}`
}
