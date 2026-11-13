// 服务层统一出口（§3.1）：页面/hooks 一律从 '@/services' 取能力。
// 分层：repository = 数据存储与访问；logic = 业务逻辑（纯函数）；cloud = 唯一后端调用出口。
export * as repository from './repository'
export * as logic from './logic'
export { callCloud, CloudError, CLOUD_FUNCTION } from './cloud'
export type { CloudResult } from './cloud'
