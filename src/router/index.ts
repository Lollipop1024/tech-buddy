import Taro from '@tarojs/taro'
import type { TabKey } from '@/types/design'

/**
 * 路由服务层（§3.1）：把 4 个设计稿页面的跳转收敛为语义化 API。
 * 画布底栏为自绘 TabBar（app.config.ts 不再注册微信原生 tabBar），
 * 因此统一使用 reLaunch：清空页面栈，H5 / 小程序两端行为一致，
 * 不会在返回时回到上一个 tab，也不会出现原生 + 自绘双底栏。
 */
export const TAB_ROUTES: Readonly<Record<TabKey, string>> = {
  home: '/pages/home/index',
  practice: '/pages/practice/index',
  bank: '/pages/question-bank/index',
  mine: '/pages/mine/index'
}

/**
 * 切换到指定 tab 页面
 * @param key - 目标页面标识（home / practice / bank / mine）
 * @returns 无返回值；导航失败由 Taro 的 reject 统一处理
 */
export function goTab(key: TabKey): void {
  void Taro.reLaunch({ url: TAB_ROUTES[key] })
}

/** 前往首页 */
export const goHome = (): void => goTab('home')

/** 前往小试牛刀（练习页） */
export const goPractice = (): void => goTab('practice')

/** 前往题库 */
export const goQuestionBank = (): void => goTab('bank')

/** 前往我的；历史记录入口即「我的」页的练习记录 */
export const goHistory = (): void => goTab('mine')

/** 前往我的 */
export const goMine = (): void => goTab('mine')

/**
 * 进入面试/练习流程（保留旧 API 签名，修复原先指向未注册页面的死链）。
 * @param jobId - 岗位标识，作为 query 传给练习页，便于后续扩展
 */
export const goInterview = (jobId: string): void => {
  void Taro.reLaunch({ url: `${TAB_ROUTES.practice}?jobId=${encodeURIComponent(jobId)}` })
}
