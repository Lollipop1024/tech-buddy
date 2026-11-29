import { create } from 'zustand'
import Taro from '@tarojs/taro'
import { resolveMode } from '@/theme'
import type { ThemeName, ThemeMode, ThemeModeSetting } from '@/theme'

const KEY = 'app_theme_v1'

/** 系统深浅模式的媒体查询条件：H5 端用于启动探测 */
const SYSTEM_QUERY = '(prefers-color-scheme: dark)'

function read(): Partial<{ theme: ThemeName; mode: ThemeModeSetting }> {
  try {
    return Taro.getStorageSync(KEY) || {}
  } catch {
    return {}
  }
}

function write(v: { theme: ThemeName; mode: ThemeModeSetting }) {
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
  setTheme: (t: ThemeName) => void
  setMode: (m: ThemeModeSetting) => void
  toggleMode: () => void
}

const init = read()
// 默认选项为日间：首次使用不跟随系统，避免用户在不知情时被动切换到夜间。
const initialMode: ThemeModeSetting = init.mode ?? 'light'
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
    write({ theme: get().theme, mode })
    // 切换为 system 时立即按当前系统模式生效；切换为显式模式时脱离系统跟随
    set({ mode, resolvedMode: resolveMode(mode, get().systemMode) })
  }

  // 模块加载即开始监听系统主题变化（小程序端 App 生命周期内常驻）
  observeSystem(set, get)

  return {
    theme: init.theme ?? 'cartoon',
    mode: initialMode,
    resolvedMode: resolveMode(initialMode, initialSystem),
    systemMode: initialSystem,
    setTheme: (theme) => {
      write({ theme, mode: get().mode })
      set({ theme })
    },
    setMode: applyMode,
    toggleMode: () => {
      // 跟随系统时按当前实际模式折叠为显式模式，避免 toggle 结果与系统冲突
      const current = get().resolvedMode
      applyMode(current === 'light' ? 'dark' : 'light')
    }
  }
})
