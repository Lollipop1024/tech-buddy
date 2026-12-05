// 主题注册表（ui-design-spec.md §3）：6 风格 × 2 模式，均为 CSS 变量取值。
// 视觉基准：《AI Agent 项目面试回答手册》(ai-agent-interview-prep.html) ——
//   · 品牌色：靛蓝 #4F46E5（primary）→ 紫 #7C3AED（accent，同 hero 渐变终点色）
//   · 中性色：Tailwind gray 系（bg #FAFAFA / border #E5E7EB / text #1F2937 / sub #6B7280）
//   · 语义色：success #10B981 / warning(amber) #F59E0B / danger #EF4444
//   · 卡片：白底 + 1px 灰边 + 大圆角（toc 16px / tech-point 20px）+ 极浅阴影
// 新增主题只需在此补充一套取值并在 app.scss 增加对应选择器块，组件层无需改动。

export type ThemeName = 'cartoon' | 'minimal' | 'cool' | 'ocean' | 'sand' | 'fresh'
/** 解析后的实际模式（用于 CSS 变量取值），只有两种 */
export type ThemeMode = 'light' | 'dark'
/** 用户可设置的三态选项：在 light/dark 之上增加 system（跟随手机系统） */
export type ThemeModeSetting = ThemeMode | 'system'

export interface ThemeVars {
  '--primary': string
  /** 主色实心背景上的文字颜色：深色主色用白字，浅色主色（如护眼夜间）用深色字 */
  '--on-primary': string
  '--primary-soft': string
  // 阅读日历热力分级：在卡片表面上均 ≥3:1，且按 1→3 逐级加深/提亮
  '--heat-1': string
  '--heat-2': string
  '--heat-3': string
  '--accent': string
  '--bg': string
  '--surface': string
  '--surface-2': string
  /**
   * 毛玻璃覆盖层的半透明着色（与 --surface 同色相、透明度 0.84）。
   * 高不透明度是刻意选择：即使运行环境忽略 backdrop-filter，文字对比度仍接近实底。
   */
  '--glass-tint': string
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
  '--heat-1': '#7B74EC', '--heat-2': '#645CE8', '--heat-3': '#4F46E5',
  '--on-primary': '#FFFFFF',
  '--primary-soft': '#EEF2FF',
  '--accent': '#7C3AED',
  '--bg': '#FAFAFA',
  '--surface': '#FFFFFF',
  '--surface-2': '#F9FAFB',
  '--glass-tint': 'rgba(255,255,255,0.84)',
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
  '--heat-1': '#6670C6', '--heat-2': '#747EE0', '--heat-3': '#818CF8',
  // 夜间主色是浅靛紫，白字仅 2.98:1；改用深墨蓝字保证实心按钮/表头可读
  '--on-primary': '#151A33',
  '--primary-soft': '#26295B',
  '--accent': '#A78BFA',
  '--bg': '#0F1222',
  '--surface': '#171A2E',
  '--surface-2': '#1F2340',
  '--glass-tint': 'rgba(23,26,46,0.84)',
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
  '--heat-1': '#639386', '--heat-2': '#488071', '--heat-3': '#2F6F5E',
  '--on-primary': '#FFFFFF',
  '--primary-soft': '#E6F2ED',
  '--accent': '#4A8F78',
  '--bg': '#F2F7F4',
  '--surface': '#FFFFFF',
  '--surface-2': '#F7FAF8',
  '--glass-tint': 'rgba(255,255,255,0.84)',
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
  '--heat-1': '#669D86', '--heat-2': '#73B198', '--heat-3': '#7FC4A8',
  // 护眼夜间主色是浅绿，白字对比不足；改用深墨绿字保证实心按钮/表头可读
  '--on-primary': '#121C17',
  '--primary-soft': '#1E332B',
  '--accent': '#A8D8C4',
  '--bg': '#121C17',
  '--surface': '#1A2821',
  '--surface-2': '#22342B',
  '--glass-tint': 'rgba(26,40,33,0.84)',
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
  '--heat-1': '#D05CDE', '--heat-2': '#C840D8', '--heat-3': '#C026D3',
  '--on-primary': '#FFFFFF',
  '--primary-soft': '#FAE8FF',
  '--accent': '#7C3AED',
  '--bg': '#FBF7FF',
  '--surface': '#FFFFFF',
  '--surface-2': '#F8F3FE',
  '--glass-tint': 'rgba(255,255,255,0.84)',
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
  '--heat-1': '#B560C5', '--heat-2': '#D06DE0', '--heat-3': '#E879F9',
  // 酷炫夜间主色是浅品红，同样改用深色字
  '--on-primary': '#1A1020',
  '--primary-soft': '#3B1D47',
  '--accent': '#A78BFA',
  '--bg': '#130E1C',
  '--surface': '#1D1428',
  '--surface-2': '#271B35',
  '--glass-tint': 'rgba(29,20,40,0.84)',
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
  '--heat-1': '#428EB8', '--heat-2': '#217BAC', '--heat-3': '#0369A1',
  '--on-primary': '#FFFFFF',
  '--primary-soft': '#E0F2FE',
  '--accent': '#0891B2',
  '--bg': '#F0F9FF',
  '--surface': '#FFFFFF',
  '--surface-2': '#F0F9FF',
  '--glass-tint': 'rgba(255,255,255,0.84)',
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
  '--heat-1': '#2DA0D6', '--heat-2': '#33AFE7', '--heat-3': '#38BDF8',
  // 夜间主色为浅蓝，配深墨蓝字保证实心按钮/表头对比度
  '--on-primary': '#082F49',
  '--primary-soft': '#0C4A6E',
  '--accent': '#22D3EE',
  '--bg': '#082F49',
  '--surface': '#0C4A6E',
  '--surface-2': '#075985',
  '--glass-tint': 'rgba(12,74,110,0.84)',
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

// 雾砂：低饱和暖灰（greige）+ 米纸底 —— 替换原「暖阳」高饱和橙系。
// 选择依据：阅读类产品宜用中性暖灰主色（设计库 Book & Reading Tracker 的 stone #78716C），
// 页面底不用纯白而用米纸色，正文用暖炭灰而非纯黑，把正文对比控制在 5~11:1：
// 既满足 WCAG AA 长文阅读，又避免纯黑白与高饱和色带来的眩光与视觉疲劳。
// 与已有风格分离：卡通靛蓝 / 护眼豆绿 / 酷炫品红 / 海洋青蓝 / 清新薄荷均为彩色相，
// 本套是无彩色偏暖的灰调，色相上不重合。
const sandLight: ThemeVars = {
  '--primary': '#78695C',
  '--heat-1': '#A08C77', '--heat-2': '#8A7866', '--heat-3': '#78695C',
  '--on-primary': '#FFFFFF',
  '--primary-soft': '#EDE2D6',
  '--accent': '#806A57',
  '--bg': '#F7F3ED',
  '--surface': '#FCFAF6',
  '--surface-2': '#EFEAE2',
  '--glass-tint': 'rgba(252,250,246,0.84)',
  '--border': '#E2D9CC',
  '--text': '#3A342E',
  '--text-sub': '#655C52',
  // 弱文字在 bg/surface/surface-2 三种浅底上分别为 5.14/5.45/4.75:1，不低于 AA
  '--text-weak': '#706559',
  '--success': '#4F7A63',
  '--warning': '#9A6B2F',
  '--danger': '#A8544B',
  '--checkin': '#78695C',
  '--success-soft': '#DDE9E1',
  '--warning-soft': '#F5E9D6',
  '--danger-soft': '#F7E4E0',
  '--hero-gradient': 'linear-gradient(135deg, #78695C 0%, #866F5B 100%)',
  '--radius': '22rpx',
  '--radius-lg': '30rpx',
  '--shadow': '0 4rpx 20rpx rgba(90,72,56,0.08)',
  '--font-family': baseFont,
  '--dir-frontend': '#78695C',
  '--dir-frontend-soft': '#EDE2D6',
  '--dir-backend': '#4F7A63',
  '--dir-backend-soft': '#DDE9E1',
  '--dir-ai': '#7A6A8F',
  '--dir-ai-soft': '#EDE8F2',
  '--dir-scenario': '#8A5E2A',
  '--dir-scenario-soft': '#F5E9D6'
}

const sandDark: ThemeVars = {
  '--primary': '#D7C3AC',
  '--heat-1': '#8A7866', '--heat-2': '#A9947C', '--heat-3': '#D7C3AC',
  // 夜间主色为浅砂色，配深暖褐字保证实心按钮与表头可读（9.41:1）
  '--on-primary': '#2A1F16',
  '--primary-soft': '#4A3B2E',
  '--accent': '#E3CDB6',
  '--bg': '#1F1B17',
  '--surface': '#2A251F',
  '--surface-2': '#352F27',
  '--glass-tint': 'rgba(42,37,31,0.84)',
  '--border': '#4B4238',
  '--text': '#F2ECE3',
  '--text-sub': '#CBC0B3',
  // 次级面比卡片面更亮，弱文字取暖灰褐，三底对比 6.86/6.09/5.31:1
  '--text-weak': '#B0A291',
  '--success': '#7FCBA4',
  '--warning': '#D9B36F',
  '--danger': '#D98E86',
  '--checkin': '#D9B36F',
  '--success-soft': '#1E332A',
  '--warning-soft': '#463822',
  '--danger-soft': '#452622',
  '--hero-gradient': 'linear-gradient(135deg, #4A3B2E 0%, #78695C 100%)',
  '--radius': '22rpx',
  '--radius-lg': '30rpx',
  '--shadow': '0 8rpx 24rpx rgba(0,0,0,0.28)',
  '--font-family': baseFont,
  '--dir-frontend': '#D7C3AC',
  '--dir-frontend-soft': '#4A3B2E',
  '--dir-backend': '#7FCBA4',
  '--dir-backend-soft': '#1E332A',
  '--dir-ai': '#C5B4D8',
  '--dir-ai-soft': '#3D3446',
  '--dir-scenario': '#D9B36F',
  '--dir-scenario-soft': '#463822'
}

// 小清新：薄荷青绿系，浅底通透、主色沉稳，适合轻松专注；中圆角 + 轻阴影。
const freshLight: ThemeVars = {
  '--primary': '#0F766E',
  '--heat-1': '#4B9892', '--heat-2': '#2C867F', '--heat-3': '#0F766E',
  '--on-primary': '#FFFFFF',
  '--primary-soft': '#CCFBF1',
  '--accent': '#14B8A6',
  '--bg': '#F0FDFA',
  '--surface': '#FFFFFF',
  '--surface-2': '#F0FDFA',
  '--glass-tint': 'rgba(255,255,255,0.84)',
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
  '--heat-1': '#26B2A2', '--heat-2': '#2AC4B1', '--heat-3': '#2DD4BF',
  // 夜间主色为浅薄荷，配深墨绿字保证对比度
  '--on-primary': '#042F2E',
  '--primary-soft': '#134E4A',
  '--accent': '#5EEAD4',
  '--bg': '#042F2E',
  '--surface': '#134E4A',
  '--surface-2': '#115E59',
  '--glass-tint': 'rgba(19,78,74,0.84)',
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
  sand: { light: sandLight, dark: sandDark },
  fresh: { light: freshLight, dark: freshDark }
}

export const THEME_OPTIONS: { name: ThemeName; label: string }[] = [
  { name: 'cartoon', label: '卡通' },
  { name: 'minimal', label: '护眼' },
  { name: 'cool', label: '酷炫' },
  { name: 'ocean', label: '海洋' },
  { name: 'sand', label: '雾砂' },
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
