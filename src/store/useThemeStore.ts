import { create } from 'zustand'
import Taro from '@tarojs/taro'
import type { ThemeName, ThemeMode } from '../theme'

const KEY = 'app_theme_v1'

function read(): Partial<{ theme: ThemeName; mode: ThemeMode }> {
  try {
    return Taro.getStorageSync(KEY) || {}
  } catch {
    return {}
  }
}

function write(v: { theme: ThemeName; mode: ThemeMode }) {
  try {
    Taro.setStorageSync(KEY, v)
  } catch {
    /* 忽略持久化失败 */
  }
}

interface ThemeState {
  theme: ThemeName
  mode: ThemeMode
  setTheme: (t: ThemeName) => void
  setMode: (m: ThemeMode) => void
  toggleMode: () => void
}

const init = read()

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: init.theme ?? 'cartoon',
  mode: init.mode ?? 'light',
  setTheme: (theme) => {
    write({ theme, mode: get().mode })
    set({ theme })
  },
  setMode: (mode) => {
    write({ theme: get().theme, mode })
    set({ mode })
  },
  toggleMode: () => {
    const mode: ThemeMode = get().mode === 'light' ? 'dark' : 'light'
    write({ theme: get().theme, mode })
    set({ mode })
  }
}))
