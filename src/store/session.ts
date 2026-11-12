import { create } from 'zustand'

interface SessionState {
  activeJobId: string | null
  setActiveJob: (jobId: string | null) => void
}

// 客户端会话态（§3.4）：仅存 UI/会话级状态，不存服务端原始响应
export const useSessionStore = create<SessionState>((set) => ({
  activeJobId: null,
  setActiveJob: (jobId) => set({ activeJobId: jobId })
}))
