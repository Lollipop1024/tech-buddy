import { useQuery } from '@tanstack/react-query'
import { callCloud } from './cloud'
import type { QuestionItem } from '@/types'

// 服务端数据走 TanStack Query（§3.4），不进 Zustand；
// 只消费已发布题目，避免 draft/archived 泄漏（§4.12.2）
export function useQuestionsQuery(jobRole?: string) {
  return useQuery({
    queryKey: ['questions', jobRole],
    queryFn: () =>
      callCloud<QuestionItem[]>('listPublishedQuestions', {
        jobRole,
        status: 'published'
      })
  })
}
