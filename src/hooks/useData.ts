import { useQuery } from '@tanstack/react-query'
import { questions, homeSeed, practiceSeed, mineSeed } from '../mock/seed'
import type { Category, QuestionTypeUi, DifficultyUi } from '../mock/seed'

const delay = (ms = 400) => new Promise((r) => setTimeout(r, ms))

export interface QuestionQuery {
  category?: Category | '全部'
  type?: QuestionTypeUi | '全部'
  difficulty?: DifficultyUi | '全部'
  keyword?: string
}

export function useQuestions(q: QuestionQuery = {}) {
  return useQuery({
    queryKey: ['questions', q],
    queryFn: async () => {
      await delay()
      return questions.filter((it) => {
        if (q.category && q.category !== '全部' && it.category !== q.category) return false
        if (q.type && q.type !== '全部' && it.type !== q.type) return false
        if (q.difficulty && q.difficulty !== '全部' && it.difficulty !== q.difficulty) return false
        if (q.keyword && !it.title.includes(q.keyword)) return false
        return true
      })
    }
  })
}

export function useHome() {
  return useQuery({ queryKey: ['home'], queryFn: async () => { await delay(); return homeSeed } })
}

export function usePractice() {
  return useQuery({ queryKey: ['practice'], queryFn: async () => { await delay(); return practiceSeed } })
}

export function useMine() {
  return useQuery({ queryKey: ['mine'], queryFn: async () => { await delay(); return mineSeed } })
}
