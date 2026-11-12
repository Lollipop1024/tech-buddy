/**
 * 个人资料编辑的校验与常量（纯函数，便于单元测试与复用）。
 * 规则来源：需求明确各字段输入规则（字数限制 / 格式要求）。
 */
import type { ProfileFieldErrors, UserProfile } from '@/types/profile'

/** 各字段输入上限（集中为语义常量，禁止裸写数字，见 AGENTS.md §2.2） */
export const PROFILE_LIMITS = {
  /** 昵称最少字符数（去除首尾空白后） */
  nicknameMin: 1,
  /** 昵称最多字符数（中文/字母/数字均按 1 个字符计） */
  nicknameMax: 20,
  /** 个性签名最多字符数 */
  signatureMax: 50,
  /** 生日年份下限（早于该年份视为无效） */
  birthYearMin: 1900
} as const

/**
 * 统计「可见字符数」：用扩展运算符把字符串拆成码点数组，
 * 避免 emoji / 代理对等按 UTF-16 长度被多算，保证与用户视觉一致。
 * @param value - 待统计字符串
 * @returns 字符个数（去除首尾空白）
 */
export function countChars(value: string): number {
  return [...value.trim()].length
}

/**
 * 整体校验个人资料，返回字段级错误。
 * 设计：纯函数、不改入参；昵称先 trim 再校验，便于保存时复用同一份干净值。
 * @param input - 待校验资料（nickname 可能含首尾空白）
 * @returns 仅含未通过字段的错误映射；空对象表示全部通过
 */
export function validateProfile(input: UserProfile): ProfileFieldErrors {
  const errors: ProfileFieldErrors = {}
  const nickname = input.nickname.trim()

  // 昵称：必填 + 长度上限
  if (!nickname) {
    errors.nickname = '昵称不能为空'
  } else if (countChars(nickname) > PROFILE_LIMITS.nicknameMax) {
    errors.nickname = `昵称不能超过 ${PROFILE_LIMITS.nicknameMax} 个字符`
  }

  // 个性签名：选填，仅校验长度上限
  if (input.signature && countChars(input.signature) > PROFILE_LIMITS.signatureMax) {
    errors.signature = `个性签名不能超过 ${PROFILE_LIMITS.signatureMax} 个字符`
  }

  // 生日：选填，填写时校验格式 / 有效性 / 是否未来 / 年份下限
  if (input.birthday) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.birthday)
    if (!match) {
      errors.birthday = '生日格式应为 YYYY-MM-DD'
    } else {
      const year = Number(match[1])
      const month = Number(match[2])
      const day = Number(match[3])
      const date = new Date(year, month - 1, day)
      const isRealDate =
        date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
      if (!isRealDate) {
        errors.birthday = '生日不是有效日期'
      } else if (date.getTime() > Date.now()) {
        errors.birthday = '生日不能晚于今天'
      } else if (year < PROFILE_LIMITS.birthYearMin) {
        errors.birthday = `生日年份不能早于 ${PROFILE_LIMITS.birthYearMin}`
      }
    }
  }

  // 性别为枚举且必有值，无需校验
  return errors
}
