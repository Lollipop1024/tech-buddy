// 服务层统一出口：页面 / hooks 一律从 '@/services' 取能力。
// cloud = 唯一后端出口；knowledge = 目录校验/检索/用户态；admin.api = 管理端 action 封装。
export { callCloud, CloudError, CLOUD_FUNCTION } from './cloud'
export type { CloudResult } from './cloud'
export * from './knowledge'
export * from './admin.api'
