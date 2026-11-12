// 本地 Mock 数据：在没有运行云函数后端时，用于页面开发与画布还原验证。
// 字段形态对齐 types/domain.ts 的 QuestionItem，未来替换为 callCloud 即可。

export const CATEGORIES = ['前端', '后端', 'AI', '场景题'] as const
export type Category = (typeof CATEGORIES)[number]

export type QuestionTypeUi = 'single' | 'multiple' | 'judge'
export type DifficultyUi = '简单' | '中等' | '困难'

export interface UiQuestion {
  id: string
  title: string
  category: Category
  type: QuestionTypeUi
  difficulty: DifficultyUi
  favorCount: number
  practicedRate: number // 0-100
}

export const questions: UiQuestion[] = [
  { id: 'q1', title: 'Vue 3 响应式原理与依赖收集机制', category: '前端', type: 'single', difficulty: '中等', favorCount: 86, practicedRate: 64 },
  { id: 'q2', title: 'React 并发渲染与 Fiber 调度', category: '前端', type: 'multiple', difficulty: '困难', favorCount: 52, practicedRate: 38 },
  { id: 'q3', title: '浏览器事件循环与微任务执行顺序', category: '前端', type: 'judge', difficulty: '简单', favorCount: 40, practicedRate: 72 },
  { id: 'q4', title: 'Spring Boot 自动装配原理', category: '后端', type: 'multiple', difficulty: '中等', favorCount: 86, practicedRate: 38 },
  { id: 'q5', title: 'MySQL 索引失效的常见场景', category: '后端', type: 'single', difficulty: '困难', favorCount: 64, practicedRate: 0 },
  { id: 'q6', title: 'Redis 缓存穿透与击穿的区别', category: '后端', type: 'single', difficulty: '简单', favorCount: 152, practicedRate: 72 },
  { id: 'q7', title: 'Transformer 注意力机制的作用', category: 'AI', type: 'single', difficulty: '中等', favorCount: 128, practicedRate: 50 },
  { id: 'q8', title: '大模型微调与提示工程的区别', category: 'AI', type: 'judge', difficulty: '简单', favorCount: 95, practicedRate: 30 },
  { id: 'q9', title: '高并发下缓存与数据库一致性方案', category: '场景题', type: 'multiple', difficulty: '困难', favorCount: 110, practicedRate: 20 },
  { id: 'q10', title: '设计短链系统的核心要点', category: '场景题', type: 'single', difficulty: '中等', favorCount: 73, practicedRate: 45 }
]

export const homeSeed = {
  greeting: '早安，距面试还有 28 天',
  todayProgress: { done: 8, total: 12 },
  stats: { daily: 3, total: 126, target: 10 },
  continuePractice: { title: '前端 · 框架原理', lastTime: '昨天 21:30', done: 8, total: 12 },
  totalCount: 3268,
  highFreq: [
    { id: 'h1', title: 'Vue 3 响应式原理与依赖收集机制', category: '前端', type: 'single' as QuestionTypeUi, difficulty: '中等' as DifficultyUi },
    { id: 'h2', title: 'Spring Boot 自动装配原理', category: '后端', type: 'multiple' as QuestionTypeUi, difficulty: '中等' as DifficultyUi },
    { id: 'h3', title: '高并发下缓存与数据库一致性方案', category: '场景题', type: 'multiple' as QuestionTypeUi, difficulty: '困难' as DifficultyUi }
  ]
}

export const practiceSeed = {
  quick: { title: '随机 10 题快练', desc: '全栈随机抽题 · 约 10 分钟', sub: '覆盖前端到后端核心考点' },
  modes: [
    { key: 'single', label: '单选题', desc: '基础概念 · 快速作答' },
    { key: 'multiple', label: '多选题', desc: '进阶概念 · 多选作答' },
    { key: 'judge', label: '判断题', desc: '概念辨析 · 判断正误' }
  ],
  targets: [
    { label: '前端 · 框架原理', rate: 0.6 },
    { label: '后端 · JVM', rate: 0.4 },
    { label: 'AI · 模型基础', rate: 0.3 }
  ],
  recent: { title: '前端综合', time: '2 小时前', rate: 0.85 }
}

export const mineSeed = {
  profile: { name: '林小满', role: 'Java 全栈工程师', sub: 'Java 全栈方向 · 备考 46 天 · ID 88291' },
  stats: [
    { label: '累计做题', value: '1,268' },
    { label: '正确率', value: '82%' },
    { label: '连续天数', value: '23' }
  ],
  achievements: [
    { icon: '🏅', label: '连续打卡 23 天' },
    { icon: '🔥', label: '本周刷题 56 道' },
    { icon: '⭐', label: '收藏 128 题' }
  ],
  services: [
    { icon: '⚙️', label: '通用设置' },
    { icon: '📊', label: '学习周报' }
  ]
}
