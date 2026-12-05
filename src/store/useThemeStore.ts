import { create } from 'zustand'
import Taro from '@tarojs/taro'
import { resolveMode, THEME_OPTIONS } from '@/theme'
import type { ThemeName, ThemeMode, ThemeModeSetting } from '@/theme'

const KEY = 'app_theme_v1'

/** 系统深浅模式的媒体查询条件：H5 端用于启动探测 */
const SYSTEM_QUERY = '(prefers-color-scheme: dark)'

/** 外观设置持久化结构：主题风格、明暗模式与毛玻璃开关共用同一份本机配置 */
interface AppearancePersisted {
  theme: ThemeName
  mode: ThemeModeSetting
  glassEnabled: boolean
}

function read(): Partial<AppearancePersisted> {
  try {
    return Taro.getStorageSync(KEY) || {}
  } catch {
    return {}
  }
}

function write(v: AppearancePersisted) {
  try {
    Taro.setStorageSync(KEY, v)
  } catch {
    /* 忽略持久化失败 */
  }
}

/**
 * 启动时探测系统模式：
 * H5 走 matchMedia；小程序走 getAppBaseInfo().theme（getSystemInfoSync 的官方替代）；都拿不到时回退日间。
 */
function detectSystemMode(): ThemeMode {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia(SYSTEM_QUERY).matches ? 'dark' : 'light'
    }
  } catch {
    /* 探测失败时继续尝试应用基础信息 */
  }
  try {
    const theme = Taro.getAppBaseInfo().theme
    if (theme === 'dark') return 'dark'
    if (theme === 'light') return 'light'
  } catch {
    /* 忽略，回退日间 */
  }
  return 'light'
}

interface ThemeState {
  theme: ThemeName
  /** 用户设置的模式（含 system）；持久化的是该值 */
  mode: ThemeModeSetting
  /** 解析后的实际模式，供 CSS class、图标着色等消费方使用 */
  resolvedMode: ThemeMode
  /** 手机系统当前的深浅模式，用于 system 选项的实时跟随 */
  systemMode: ThemeMode
  /** 用户是否启用毛玻璃；开启时导航层与弹窗遮罩使用背景模糊，卡片正文始终实底 */
  glassEnabled: boolean
  setTheme: (t: ThemeName) => void
  setMode: (m: ThemeModeSetting) => void
  toggleMode: () => void
  setGlassEnabled: (enabled: boolean) => void
}

const init = read()
// 默认选项为日间：首次使用不跟随系统，避免用户在不知情时被动切换到夜间。
const initialMode: ThemeModeSetting = init.mode ?? 'light'
/**
 * 风格被替换后（如旧「暖阳」），本机持久化的名字可能已不在注册表里。
 * 不校验会让 themes[theme] 为 undefined，页面拿不到任何 CSS 变量；这里回退默认风格。
 */
const initialTheme: ThemeName = THEME_OPTIONS.some((option) => option.name === init.theme)
  ? (init.theme as ThemeName)
  : 'cartoon'
/**
 * 毛玻璃默认开启：效果只落在两处常驻导航层与弹窗遮罩，且不支持的引擎会自动回退实底，
 * 不存在功能风险。只有显式存过 false 才视为用户主动关闭，避免坏数据误关。
 */
const initialGlassEnabled = init.glassEnabled !== false
const initialSystem = detectSystemMode()

/** 订阅系统主题变化：跟随系统时实时更新实际模式；显式日间/夜间不受系统变化影响 */
function observeSystem(set: (state: Partial<ThemeState>) => void, get: () => ThemeState): void {
  try {
    Taro.onThemeChange((res: { theme?: ThemeMode }) => {
      const next: ThemeMode = res?.theme === 'dark' ? 'dark' : 'light'
      if (get().mode === 'system') {
        set({ systemMode: next, resolvedMode: next })
      } else {
        set({ systemMode: next })
      }
    })
  } catch {
    /* 端不支持主题监听时，系统切换只在下次启动时生效 */
  }
}

export const useThemeStore = create<ThemeState>((set, get) => {
  const applyMode = (mode: ThemeModeSetting): void => {
    write({ theme: get().theme, mode, glassEnabled: get().glassEnabled })
    // 切换为 system 时立即按当前系统模式生效；切换为显式模式时脱离系统跟随
    set({ mode, resolvedMode: resolveMode(mode, get().systemMode) })
  }

  // 模块加载即开始监听系统主题变化（小程序端 App 生命周期内常驻）
  observeSystem(set, get)

  return {
    theme: initialTheme,
    mode: initialMode,
    resolvedMode: resolveMode(initialMode, initialSystem),
    systemMode: initialSystem,
    glassEnabled: initialGlassEnabled,
    setTheme: (theme) => {
      write({ theme, mode: get().mode, glassEnabled: get().glassEnabled })
      set({ theme })
    },
    setMode: applyMode,
    toggleMode: () => {
      // 跟随系统时按当前实际模式折叠为显式模式，避免 toggle 结果与系统冲突
      const current = get().resolvedMode
      applyMode(current === 'light' ? 'dark' : 'light')
    },
    setGlassEnabled: (glassEnabled) => {
      // 与主题/模式共用 app_theme_v1：一次写入保证下次冷启动按同一份快照恢复
      write({ theme: get().theme, mode: get().mode, glassEnabled })
      set({ glassEnabled })
    }
  }
})
