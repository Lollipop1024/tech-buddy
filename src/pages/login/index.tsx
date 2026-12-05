import { Button, Input, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useEffect, useState } from 'react'
import ThemeIcon from '@/components/design/ThemeIcon'
import AppShell from '@/components/layout/AppShell'
import { goMine } from '@/router'
import { requestWechatNickname } from '@/services/auth'
import { useAuthStore } from '@/store/auth'
import { useSyncStore } from '@/store/sync'
import { isValidPhone, isValidPhoneCode, PHONE_CODE_LENGTH, SMS_RESEND_MS } from '@/utils/auth'
import type { NicknameAuthFailure } from '@/services/auth'
import styles from './index.module.scss'

/** 登录方式：微信静默授权 / 手机号验证码 */
type LoginMode = 'wechat' | 'phone'

/** 登录方式展示文案 */
const MODE_LABELS: Record<LoginMode, string> = {
  wechat: '微信登录',
  phone: '手机号登录'
}

/** 微信昵称展示上限：与云端 auth.js 的 NICKNAME_MAX_CHARS 保持一致 */
const NICKNAME_MAX_CHARS = 20

/** 昵称授权未成功时的提示：明确告知原因，并给出手动输入入口 */
const NICKNAME_HINTS: Record<NicknameAuthFailure, string> = {
  denied: '你未同意授权昵称，请在下方手动填写后再登录',
  anonymous: '微信未提供可用昵称，请在下方手动填写；也可点击输入框选择微信昵称',
  unavailable: '昵称授权暂不可用，请在下方手动填写后再登录'
}

/**
 * 账号登录页：两种登录方式共用一条「登录成功 → 绑定云端数据 → 返回来源页」链路。
 *
 * 身份以云函数 getWXContext().OPENID 为准，微信登录的 code 仅确认授权时序；
 * 手机号只是绑定到当前微信身份的联系方式，不会把数据挂到号码上。
 * 未登录用户仍可正常使用本地知识库，本页只负责开启跨设备同步的账户前提。
 */
export default function Login() {
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)
  const signInWithWechat = useAuthStore((state) => state.signInWithWechat)
  const requestPhoneCode = useAuthStore((state) => state.requestPhoneCode)
  const signInWithPhone = useAuthStore((state) => state.signInWithPhone)

  const [mode, setMode] = useState<LoginMode>('wechat')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  /** 微信昵称：授权成功后自动回填，用户仍可在输入框中修改 */
  const [nickname, setNickname] = useState(() => user?.nickname ?? '')
  /** 微信登录步骤：idle=等待授权，confirm=昵称确认（可手动修改） */
  const [profileStage, setProfileStage] = useState<'idle' | 'confirm'>('idle')
  /** 昵称授权结果提示，确认步骤中展示 */
  const [profileHint, setProfileHint] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [devCode, setDevCode] = useState('')
  /** 重发截止时间戳；0 表示当前允许发送 */
  const [resendAt, setResendAt] = useState(0)
  const [now, setNow] = useState(() => Date.now())

  // 倒计时只依赖截止时间戳，页面被系统回收后重建也不会出现负秒数
  useEffect(() => {
    if (resendAt <= 0) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [resendAt])
  const countdown = resendAt > 0 ? Math.max(0, Math.ceil((resendAt - now) / 1000)) : 0

  /**
   * 登录成功后的统一收尾：先把本机暂存态与账户绑定，再返回来源页。
   * 同步失败不回滚登录——数据仍在本地暂存区，下次触发继续上传。
   */
  const finishLogin = async (): Promise<void> => {
    let synced = false
    try {
      synced = (await useSyncStore.getState().syncNow()).success
    } catch {
      synced = false
    }
    Taro.showToast({
      title: synced ? '登录成功，数据已同步' : '登录成功，数据将稍后同步',
      icon: 'none',
      duration: 1500
    })
    const pages = Taro.getCurrentPages()
    if (pages.length > 1) void Taro.navigateBack()
    else goMine()
  }

  /**
   * 第一步：点击登录按钮立即拉起微信官方授权弹窗（desc 中说明获取昵称与用途）。
   * 授权成功自动回填昵称；拒绝/失败也进入确认步骤，只是改为手动输入并给出提示。
   */
  const handleWechatLogin = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError('')
    const auth = await requestWechatNickname()
    setBusy(false)
    if (auth.success) {
      setNickname(auth.nickname)
      setProfileHint('已获取你的微信昵称，确认无误或修改后再登录')
    } else {
      setProfileHint(NICKNAME_HINTS[auth.reason])
    }
    setProfileStage('confirm')
  }

  /** 第二步：昵称确认后提交登录；输入框内容可手动修改，留空则云端保留默认资料 */
  const handleConfirmNickname = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError('')
    const result = await signInWithWechat(nickname)
    setBusy(false)
    if (!result.success) {
      setError(result.message)
      return
    }
    await finishLogin()
  }

  /** 获取验证码：先做格式与倒计时校验，成功后启动 60 秒冷却 */
  const handleSendCode = async (): Promise<void> => {
    if (sending || countdown > 0) return
    if (!isValidPhone(phone)) {
      setError('请输入正确的 11 位手机号')
      return
    }
    setSending(true)
    setError('')
    setDevCode('')
    const result = await requestPhoneCode(phone)
    setSending(false)
    if (!result.success) {
      setError(result.message)
      return
    }
    const current = Date.now()
    setNow(current)
    setResendAt(current + SMS_RESEND_MS)
    if (result.devCode) {
      // 开发态云函数会把验证码回传，便于本机联调；生产环境不会有值
      setDevCode(result.devCode)
      Taro.showToast({ title: '开发模式：验证码已展示', icon: 'none' })
    } else {
      Taro.showToast({ title: '验证码已发送', icon: 'success' })
    }
  }

  /** 手机号验证码登录：两端各校验一次，避免无谓的云端请求 */
  const handlePhoneLogin = async (): Promise<void> => {
    if (busy) return
    if (!isValidPhone(phone)) {
      setError('请输入正确的 11 位手机号')
      return
    }
    if (!isValidPhoneCode(code)) {
      setError(`请输入 ${PHONE_CODE_LENGTH} 位数字验证码`)
      return
    }
    setBusy(true)
    setError('')
    const result = await signInWithPhone(phone, code)
    setBusy(false)
    if (!result.success) {
      setError(result.message)
      return
    }
    await finishLogin()
  }

  /** 退出登录：保留本机数据，仅解除账户绑定 */
  const handleLogout = (): void => {
    Taro.showModal({
      title: '退出登录',
      content: '退出后本机收藏与阅读记录仍会保留，但不再跨设备同步。',
      confirmText: '退出',
      confirmColor: '#EF4444',
      success: (result) => {
        if (!result.confirm) return
        logout()
        Taro.showToast({ title: '已退出登录', icon: 'none' })
      }
    })
  }

  return (
    <AppShell active='mine'>
      <View className={styles.header}>
        <View className={styles.headerIcon}>
          <ThemeIcon name='circleuser' state='active' size='lg' />
        </View>
        <Text className={styles.title}>账号登录</Text>
        <Text className={styles.subtitle}>登录后收藏与阅读记录可跨设备同步</Text>
      </View>

      {user ? (
        <View className={styles.card}>
          <Text className={styles.loggedTitle}>当前已登录</Text>
          <Text className={styles.loggedAccount}>
            {user.nickname || '微信用户'} · {user.phone ?? '微信账号'} ·{' '}
            {user.loginMethods.map((item) => (item === 'phone' ? '手机号' : '微信')).join(' / ')}
          </Text>
          <Text className={styles.note}>账户已与本机数据绑定，可继续阅读或退出后仅在本机使用。</Text>
          <View className={styles.primaryBtn} onClick={() => goMine()}>
            <Text>继续使用</Text>
          </View>
          <View className={styles.textBtn} onClick={handleLogout}>
            <Text>退出登录</Text>
          </View>
        </View>
      ) : (
        <View className={styles.card}>
          <View className={styles.modeTabs}>
            {(Object.keys(MODE_LABELS) as LoginMode[]).map((item) => (
              <View
                key={item}
                className={`${styles.modeTab}${mode === item ? ` ${styles.modeTabActive}` : ''}`}
                onClick={() => {
                  setMode(item)
                  setError('')
                }}
              >
                <Text>{MODE_LABELS[item]}</Text>
              </View>
            ))}
          </View>

          {mode === 'wechat' ? (
            <View className={styles.panel}>
              <Text className={styles.panelTitle}>
                {profileStage === 'confirm' ? '确认昵称' : '微信授权登录'}
              </Text>
              <Text className={styles.note}>
                {profileStage === 'confirm'
                  ? profileHint
                  : '点击登录后将弹出微信授权框，仅申请获取你的昵称用于账户展示；登录过程不会读取好友关系。'}
              </Text>
              {profileStage === 'confirm' ? (
                <>
                  <Text className={styles.fieldLabel}>微信昵称</Text>
                  <Input
                    className={styles.input}
                    type='nickname'
                    value={nickname}
                    placeholder='点击输入框选择或直接输入微信昵称'
                    maxlength={NICKNAME_MAX_CHARS}
                    onInput={(event) => {
                      setNickname(event.detail.value)
                      setError('')
                    }}
                  />
                  <Text className={styles.note}>可手动修改；留空将使用默认昵称，不影响登录。</Text>
                  <Button
                    className={`${styles.primaryBtn}${busy ? ` ${styles.btnDisabled}` : ''}`}
                    disabled={busy}
                    loading={busy}
                    onClick={() => void handleConfirmNickname()}
                  >
                    {busy ? '登录中…' : '确认并登录'}
                  </Button>
                  <View className={styles.textBtn} onClick={() => void handleWechatLogin()}>
                    <Text>重新授权获取昵称</Text>
                  </View>
                </>
              ) : (
                <Button
                  className={`${styles.primaryBtn}${busy ? ` ${styles.btnDisabled}` : ''}`}
                  disabled={busy}
                  loading={busy}
                  onClick={() => void handleWechatLogin()}
                >
                  {busy ? '授权中…' : '微信授权登录'}
                </Button>
              )}
            </View>
          ) : (
            <View className={styles.panel}>
              <Text className={styles.panelTitle}>手机号验证码登录</Text>
              <Text className={styles.fieldLabel}>手机号</Text>
              <Input
                className={styles.input}
                type='number'
                value={phone}
                placeholder='请输入 11 位手机号'
                maxlength={11}
                onInput={(event) => {
                  setPhone(event.detail.value)
                  setError('')
                }}
              />
              <Text className={styles.fieldLabel}>验证码</Text>
              <View className={styles.codeRow}>
                <Input
                  className={styles.codeInput}
                  type='number'
                  value={code}
                  placeholder={`${PHONE_CODE_LENGTH} 位验证码`}
                  maxlength={PHONE_CODE_LENGTH}
                  onInput={(event) => {
                    setCode(event.detail.value)
                    setError('')
                  }}
                />
                <View
                  className={`${styles.codeBtn}${countdown > 0 || sending ? ` ${styles.btnDisabled}` : ''}`}
                  onClick={() => void handleSendCode()}
                >
                  <Text>{sending ? '发送中…' : countdown > 0 ? `${countdown}s 后重发` : '获取验证码'}</Text>
                </View>
              </View>
              {devCode ? (
                <View className={styles.devBox}>
                  <Text className={styles.devText}>开发模式验证码：{devCode}（生产环境不会展示）</Text>
                </View>
              ) : null}
              <Button
                className={`${styles.primaryBtn}${busy ? ` ${styles.btnDisabled}` : ''}`}
                disabled={busy}
                loading={busy}
                onClick={() => void handlePhoneLogin()}
              >
                {busy ? '登录中…' : '登录'}
              </Button>
            </View>
          )}

          {error ? <View className={styles.errorBox}><Text className={styles.errorText}>{error}</Text></View> : null}
        </View>
      )}

      <View className={styles.footer}>
        <Text className={styles.note}>未登录也可以正常使用知识库，数据暂存在本机；登录后会自动关联账户并同步。</Text>
      </View>
    </AppShell>
  )
}
