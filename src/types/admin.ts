/** 管理端鉴权契约：不返回管理员名单，只返回布尔与初始化提示 */
export interface CheckAdminResult {
  isAdmin: boolean
  /** 未配置 ADMIN_OPENID 时为 true，便于在开发者工具里查 openid 回填 */
  needsSetup?: boolean
  /** 调用者 openid，仅用于首次绑定提示 */
  openid?: string
}
