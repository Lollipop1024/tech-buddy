// 业务逻辑层统一出口：纯函数集合，只依赖 BundleIndex / UserState 与 @/types。
// 页面与 hooks 一律从 '@/services/logic' 调用，不直接拼装派生数据。
export * from './catalog'
export * from './quiz-engine'
export * from './progress'
