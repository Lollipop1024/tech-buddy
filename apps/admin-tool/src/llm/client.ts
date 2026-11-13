// LLM 客户端：调用任意 OpenAI 兼容 /chat/completions 端点。
// 全部字段（baseURL / apiKey / model）由 settings 注入，便于替换与扩展。

import { isLLMConfigured, type LLMSettings } from './settings'

export type LLMErrorKind = 'network' | 'http' | 'parse' | 'config' | 'unknown' | 'validate'

/** 结构化错误：供上层分类展示「错误类型 / 错误信息 / 相关上下文」 */
export interface LLMError {
  kind: LLMErrorKind
  message: string
  context?: Record<string, unknown>
}

/** 请求层错误：携带分类（network / http）与 HTTP 状态码，便于上层归类展示 */
export class LLMRequestError extends Error {
  kind: LLMErrorKind
  status?: number
  constructor(message: string, kind: LLMErrorKind, status?: number) {
    super(message)
    this.name = 'LLMRequestError'
    this.kind = kind
    this.status = status
  }
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatOptions {
  temperature?: number
  maxTokens?: number
  signal?: AbortSignal
  // 流式：开启后按 SSE 增量返回（OpenAI 兼容 /v1/chat/completions）
  stream?: boolean
  // 增量回调：*Delta 为自上一帧起的增量；content / reasoning 为截至目前累计
  onDelta?: (d: {
    contentDelta?: string
    reasoningDelta?: string
    content?: string
    reasoning?: string
  }) => void
}

export interface ChatCompletionResult {
  content: string
  reasoning: string
}

// 兼容 reasoning_content / reasoning 两种字段名（不同推理模型命名不一）
function readReasoning(msg: any): string {
  return msg?.reasoning_content ?? msg?.reasoning ?? ''
}

// 解析 SSE 流式响应，累加 content / reasoning，并通过 onDelta 增量回调
async function parseStream(res: Response, opts: ChatOptions): Promise<ChatCompletionResult> {
  const reader = res.body?.getReader()
  if (!reader) throw new LLMRequestError('流式响应缺少 body', 'unknown')
  const decoder = new TextDecoder()
  let content = ''
  let reasoning = ''
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let sep: number
    // SSE 事件以空行（\n\n）分隔
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const chunk = buffer.slice(0, sep)
      buffer = buffer.slice(sep + 2)
      for (const line of chunk.split('\n')) {
        const l = line.trim()
        if (!l.startsWith('data:')) continue
        const data = l.slice(5).trim()
        if (data === '[DONE]') continue
        try {
          const json = JSON.parse(data)
          const delta = json?.choices?.[0]?.delta ?? {}
          const cd = delta.content ?? ''
          const rd = delta.reasoning_content ?? delta.reasoning ?? ''
          if (cd) content += cd
          if (rd) reasoning += rd
          opts.onDelta?.({
            contentDelta: cd || undefined,
            reasoningDelta: rd || undefined,
            content,
            reasoning
          })
        } catch {
          // 跳过非 JSON 的控制行（如心跳）
        }
      }
    }
  }
  return { content, reasoning }
}

export async function chatCompletion(
  settings: LLMSettings,
  messages: ChatMessage[],
  opts: ChatOptions = {}
): Promise<ChatCompletionResult> {
  const base = settings.baseURL.replace(/\/+$/, '')
  if (!base) throw new LLMRequestError('未配置 Base URL，无法调用 LLM', 'config')
  // 开发期走 Vite 同源代理 /llm-proxy（server.proxy 已固定转发到本地 LLM 服务），规避端点 CORS 限制；
  // 生产构建（import.meta.env.DEV 为 false）仍直连 baseURL。
  const useProxy = import.meta.env.DEV
  const url = useProxy ? '/llm-proxy/chat/completions' : `${base}/chat/completions`
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${settings.apiKey}`
  }
  const body: Record<string, unknown> = {
    model: settings.model,
    messages,
    temperature: opts.temperature ?? settings.temperature,
    max_tokens: opts.maxTokens ?? settings.maxTokens
  }
  if (opts.stream) body.stream = true
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: opts.signal
    })
  } catch (e) {
    // 网络层错误（DNS / CORS / 证书 / 离线）：归类为 network
    throw new LLMRequestError(`网络请求失败：${(e as Error).message}`, 'network')
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new LLMRequestError(`HTTP ${res.status}：${text.slice(0, 240)}`, 'http', res.status)
  }
  if (opts.stream) return parseStream(res, opts)
  const data = await res.json()
  const content: string = data?.choices?.[0]?.message?.content ?? ''
  const reasoning: string = readReasoning(data?.choices?.[0]?.message)
  return { content, reasoning }
}

/** 从模型返回中尽力提取首个 JSON 对象/数组（容错：剥离 ```json 围栏） */
export function extractJson<T = unknown>(text: string): T | null {
  if (!text) return null
  let t = text.trim()
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) t = fenced[1].trim()
  // 截取首个 { 或 [ 到末个 } 或 ]
  const start = t.search(/[[{]/)
  const end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'))
  if (start === -1 || end === -1 || end < start) return null
  try {
    return JSON.parse(t.slice(start, end + 1)) as T
  } catch {
    return null
  }
}

// —— 连接测试：发送一个最小请求，验证当前 LLM 配置是否可用，返回结构化结果 ——
export interface ConnectionTestResult {
  ok: boolean
  kind?: LLMErrorKind
  status?: number
  message: string
  model?: string
  raw?: string
}

export async function testConnection(settings: LLMSettings): Promise<ConnectionTestResult> {
  if (!isLLMConfigured(settings)) {
    return { ok: false, kind: 'config', message: '配置不完整：请填写 Base URL、API Key 与模型' }
  }
  try {
    const { content } = await chatCompletion(
      settings,
      [{ role: 'user', content: '请用一句话回复：ok' }],
      { maxTokens: 16 }
    )
    return { ok: true, message: '连接成功，模型可正常响应', model: settings.model, raw: content.slice(0, 200) }
  } catch (e) {
    if (e instanceof LLMRequestError) {
      return { ok: false, kind: e.kind, status: e.status, message: e.message }
    }
    return { ok: false, kind: 'unknown', message: (e as Error).message }
  }
}
