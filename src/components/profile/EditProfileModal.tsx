import { Image, Input, Picker, Text, Textarea, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useEffect, useState } from 'react'
import { asset } from '@/assets/icons'
import { PROFILE_LIMITS, countChars, validateProfile } from '@/utils/profile'
import type { Gender, ProfileFieldErrors, UserProfile } from '@/types/profile'
import styles from './EditProfileModal.module.scss'

/** 受控输入回调的 detail 形状（Taro Input/Textarea 的 onInput） */
type InputEvent = { detail: { value: string } }
/** 日期 Picker 的 onChange detail 形状 */
type PickerChangeEvent = { detail: { value: string } }

/** 性别可选项（顺序即展示顺序） */
const GENDER_OPTIONS: ReadonlyArray<{ value: Gender; label: string }> = [
  { value: 'male', label: '男' },
  { value: 'female', label: '女' },
  { value: 'unknown', label: '保密' }
]

/** 今天的 YYYY-MM-DD，用于生日选择器上界与缺省值 */
function todayStr(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export interface EditProfileModalProps {
  /** 是否展示弹窗；由父组件控制「查看 / 编辑」状态切换 */
  open: boolean
  /** 进入编辑时的初始资料（来自全局 store） */
  initial: UserProfile
  /** 取消：关闭且不保存 */
  onCancel: () => void
  /** 保存：父组件负责头像上传与持久化；校验通过后调用，失败抛出以中断流程 */
  onSave: (next: UserProfile) => Promise<void>
}

/**
 * 编辑资料弹窗（底部抽屉式）。
 * 结构：顶部操作条（取消 / 标题 / 保存）→ 表单（头像 / 昵称 / 性别 / 生日 / 个性签名）。
 * 校验先行：保存时整体 validateProfile，错误字段就地提示；通过后交父组件落盘。
 */
export default function EditProfileModal({ open, initial, onCancel, onSave }: EditProfileModalProps) {
  // 草稿：编辑期间的本地副本，取消即丢弃
  const [draft, setDraft] = useState<UserProfile>(initial)
  // 字段级错误：仅保存校验或输入时清除对应项错误
  const [errors, setErrors] = useState<ProfileFieldErrors>({})
  // 保存中态：禁用保存按钮，防止重复提交
  const [saving, setSaving] = useState(false)

  // 每次打开都基于最新 initial 重置草稿与错误，保证「取消后重开」干净
  useEffect(() => {
    if (open) {
      setDraft(initial)
      setErrors({})
      setSaving(false)
    }
  }, [open, initial])

  /** 局部更新草稿的某个字段 */
  const updateDraft = (patch: Partial<UserProfile>) =>
    setDraft((prev) => ({ ...prev, ...patch }))

  /** 选择头像：从相册/相机取一张，仅拿到本地临时路径用于预览 */
  const onChooseAvatar = async () => {
    try {
      const res = await Taro.chooseImage({
        count: 1,
        sizeType: ['compressed'],
        sourceType: ['album', 'camera']
      })
      const path = res.tempFilePaths?.[0]
      if (path) updateDraft({ avatar: path })
    } catch {
      // 用户取消选择，保持原值
    }
  }

  /** 保存：先整体校验，错误则提示并中断；通过则交给父组件持久化 */
  const onSaveClick = async () => {
    // 昵称在保存前 trim，存入干净值；校验同样基于 trim 后的结果
    const trimmed: UserProfile = { ...draft, nickname: draft.nickname.trim() }
    const errs = validateProfile(trimmed)
    setErrors(errs)
    if (Object.keys(errs).length > 0) {
      void Taro.showToast({ title: '请检查输入后再保存', icon: 'none' })
      return
    }
    setSaving(true)
    try {
      await onSave(trimmed)
      void Taro.showToast({ title: '保存成功', icon: 'success' })
    } catch (e) {
      console.error('[edit-profile] save failed', e)
      void Taro.showToast({ title: '保存失败，请重试', icon: 'none' })
    } finally {
      setSaving(false)
    }
  }

  // 未打开时不渲染，避免遮挡页面与占用层级
  if (!open) return null

  const signatureCount = countChars(draft.signature)

  return (
    <View className={styles.overlay}>
      <View className={styles.panel}>
        {/* 顶部操作条：取消 / 标题 / 保存 */}
        <View className={styles.bar}>
          <View className={styles.barBtn} onClick={onCancel}>
            <Text className={styles.barCancel}>取消</Text>
          </View>
          <Text className={styles.barTitle}>编辑资料</Text>
          <View className={styles.barBtn} onClick={onSaveClick}>
            <Text className={saving ? styles.barSaveDisabled : styles.barSave}>
              {saving ? '保存中' : '保存'}
            </Text>
          </View>
        </View>

        <View className={styles.body}>
          {/* 头像：预览 + 上传 */}
          <View className={styles.avatarRow}>
            <Image
              className={styles.avatar}
              src={draft.avatar || asset('default_avatar.gif')}
              mode='aspectFill'
            />
            <View className={styles.avatarBtn} onClick={onChooseAvatar}>
              <Text className={styles.avatarBtnText}>更换头像</Text>
            </View>
          </View>

          {/* 昵称 */}
          <View className={styles.field}>
            <Text className={styles.label}>昵称</Text>
            <Input
              className={styles.control}
              value={draft.nickname}
              maxlength={PROFILE_LIMITS.nicknameMax}
              placeholder='请输入昵称'
              onInput={(e: InputEvent) => {
                updateDraft({ nickname: e.detail.value })
                if (errors.nickname) setErrors((prev) => ({ ...prev, nickname: undefined }))
              }}
            />
          </View>
          {errors.nickname && <Text className={styles.error}>{errors.nickname}</Text>}

          {/* 性别 */}
          <View className={styles.field}>
            <Text className={styles.label}>性别</Text>
            <View className={styles.genderRow}>
              {GENDER_OPTIONS.map((g) => (
                <View
                  key={g.value}
                  className={`${styles.genderItem}${draft.gender === g.value ? ` ${styles.genderActive}` : ''}`}
                  onClick={() => updateDraft({ gender: g.value })}
                >
                  <Text
                    className={`${styles.genderText}${draft.gender === g.value ? ` ${styles.genderTextActive}` : ''}`}
                  >
                    {g.label}
                  </Text>
                </View>
              ))}
            </View>
          </View>

          {/* 生日 */}
          <View className={styles.field}>
            <Text className={styles.label}>生日</Text>
            <Picker
              mode='date'
              value={draft.birthday || todayStr()}
              start='1900-01-01'
              end={todayStr()}
              onChange={(e: PickerChangeEvent) => {
                updateDraft({ birthday: e.detail.value })
                if (errors.birthday) setErrors((prev) => ({ ...prev, birthday: undefined }))
              }}
            >
              <View className={styles.control}>
                <Text className={draft.birthday ? styles.pickerValue : styles.pickerPlaceholder}>
                  {draft.birthday || '请选择生日'}
                </Text>
              </View>
            </Picker>
          </View>
          {errors.birthday && <Text className={styles.error}>{errors.birthday}</Text>}

          {/* 个性签名 */}
          <View className={styles.field}>
            <Text className={styles.label}>个性签名</Text>
            <Textarea
              className={styles.textarea}
              value={draft.signature}
              maxlength={PROFILE_LIMITS.signatureMax}
              placeholder='一句话介绍自己'
              onInput={(e: InputEvent) => {
                updateDraft({ signature: e.detail.value })
                if (errors.signature) setErrors((prev) => ({ ...prev, signature: undefined }))
              }}
            />
            <Text className={styles.counter}>
              {signatureCount}/{PROFILE_LIMITS.signatureMax}
            </Text>
          </View>
        </View>
      </View>
    </View>
  )
}
