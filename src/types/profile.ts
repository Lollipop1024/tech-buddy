/**
 * 用户个人资料领域模型（编辑资料功能）。
 * 仅描述「我的」页可编辑的个人资料，与题目领域模型（./domain.ts）无耦合。
 */

/** 性别：男 / 女 / 保密（未选择） */
export type Gender = 'male' | 'female' | 'unknown'

/** 用户个人资料；所有字段均为「我的」页编辑资料表单的可编辑项 */
export interface UserProfile {
  /** 头像地址：云存储 fileID 或本地临时路径；未设置时为 null（回退默认头像） */
  avatar: string | null
  /** 昵称（必填，1-20 字符） */
  nickname: string
  /** 性别（默认保密） */
  gender: Gender
  /** 生日，格式 YYYY-MM-DD；留空表示未填写 */
  birthday: string
  /** 个性签名（选填，≤50 字符） */
  signature: string
}

/** 校验可能产出错误的字段键（性别为枚举且必有值，不参与校验） */
export type ProfileErrorField = 'nickname' | 'birthday' | 'signature'

/** 字段级错误映射：仅包含校验未通过的字段；键缺失表示该项通过 */
export type ProfileFieldErrors = Partial<Record<ProfileErrorField, string>>
