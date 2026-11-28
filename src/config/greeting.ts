/**
 * 每日问候的运行配置。
 *
 * 默认 local：用内置语句池按日期确定性选句，零网络请求、无需缓存失效处理。
 * 预留 remote：切换到一言等公开 API 时，只改本开关即可；调用方与 UI 不变。
 * remote 阶段由云函数代理外部请求，前端不直连，因此不需要配置 request 合法域名。
 */

/** 问候语数据源：local=内置池，remote=云函数代理的公开 API */
export type GreetingSource = 'local' | 'remote'

/** 当前数据源；Phase 2 接入云函数后改为 'remote' */
export const GREETING_SOURCE: GreetingSource = 'local'

/** 当天问候语的本地缓存键；只存文本与日期，不含隐私数据 */
export const GREETING_STORAGE_KEY = 'app:daily-greeting'

/** remote 阶段使用的云函数 action；Phase 1 不调用，仅登记避免散落硬编码 */
export const GREETING_CLOUD_ACTION = 'getDailyGreeting'
