// LLM 配置：baseURL / apiKey / model 等可配置项，持久化于 localStorage。
// 目的：方便后续替换与扩展不同 OpenAI 兼容端点（含自建/代理）。

export interface LLMSettings {
  baseURL: string
  apiKey: string
  model: string
  temperature: number
  maxTokens: number
  // 受控并行上限（生成阶段）：同时请求的单元数，越高越快但易触发上游限流
  concurrency: number
  // 多项选择题目标占比（0~1）：控制题型多样性，其余为单选。
  // 注：原文答案为多行（多个并列要点）的题会强制判为多选题，此比例仅作用于单要点题。
  multipleRatio: number
}

const STORAGE_KEY = 'tb-admin-llm-settings'

export const DEFAULT_SETTINGS: LLMSettings = {
  baseURL: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
  temperature: 0.3,
  maxTokens: 4096,
  concurrency: 6,
  multipleRatio: 0.3
}

export function loadSettings(): LLMSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw)
    return { ...DEFAULT_SETTINGS, ...parsed }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: LLMSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
}

/** 是否已具备调用条件（有 key + 有端点 + 有模型） */
export function isLLMConfigured(s: LLMSettings): boolean {
  return Boolean(s.apiKey?.trim() && s.baseURL?.trim() && s.model?.trim())
}
