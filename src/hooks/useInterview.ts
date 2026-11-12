import { useReducer } from 'react'

interface InterviewState {
  step: number
  answers: string[]
}

type Action =
  | { type: 'next' }
  | { type: 'answer'; payload: string }
  | { type: 'reset' }

function reducer(state: InterviewState, action: Action): InterviewState {
  switch (action.type) {
    case 'next':
      return { ...state, step: state.step + 1 }
    case 'answer':
      return { ...state, answers: [...state.answers, action.payload] }
    case 'reset':
      return { step: 0, answers: [] }
    default:
      return state
  }
}

// 面试流程状态机（§3.1 逻辑层）：逻辑与视图分离
export function useInterview() {
  return useReducer(reducer, { step: 0, answers: [] })
}
