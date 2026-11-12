import { callCloud } from './cloud'

export interface AIResponse {
  answer: string
}

// AI 调用统一经云函数代理（密钥不落端，§1.3 / §5.4）。
// askAI action 属 §5.2 MVP 待接入项，当前云函数返回明确的「未接入」结果。
export async function askAI(prompt: string): Promise<string> {
  const res = await callCloud<AIResponse>('askAI', { prompt })
  return res.answer
}
