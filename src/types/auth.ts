/**
 * 用户登录领域模型（docs/data-model.md §5.3 的 TypeScript 投影）。
 * 身份只由云函数侧的 openid 决定；客户端只消费云端返回的账户投影，不自行推断身份。
 */

/** 登录方式：微信授权 / 手机号验证码，可同时存在 */
export type LoginMethod = 'wechat' | 'phone'

/** 云端账户投影：手机号已脱敏，避免完整号码落到客户端 */
export interface AuthUser {
  /** 服务端 openid，作为同步数据的账户主键 */
  openid: string
  /** 脱敏手机号，如 138****8000；未绑定时为 null */
  phone: string | null
  /** 是否已绑定手机号 */
  phoneBound: boolean
  /** 已使用的登录方式，去重后按首次登录顺序排列 */
  loginMethods: LoginMethod[]
  /** 账户昵称：微信登录时由 input type="nickname" 采集并云端持久化；未填写为空串 */
  nickname: string
  /** 账户头像，同上 */
  avatar: string
  /**
   * 是否同意提供昵称并开启跨设备同步。
   * 微信登录点「同意并登录」为 true、点「跳过」为 false；手机号登录恒为 true。
   * 为 false 时客户端与云端均拒绝同步读写，仅本机使用。
   */
  nicknameConsent: boolean
  /** 最近一次登录时间，Unix 毫秒 */
  lastLoginAt: number
}

/** 登录 action 返回体：callCloud 已解包 result.data */
export type LoginResult = AuthUser

/** 验证码下发 action 返回体 */
export interface SendCodeResult {
  /** 验证码有效秒数 */
  expiresIn: number
  /** 允许重发的等待秒数 */
  resendIn: number
  /** 仅开发态返回明文验证码供本机联调；生产环境恒为空串 */
  devCode: string
}

/** 登录/发送验证码操作的统一结果，页面据此展示中文提示 */
export interface AuthActionResult {
  success: boolean
  message: string
  /** 开发态验证码，生产为空串 */
  devCode: string
}
