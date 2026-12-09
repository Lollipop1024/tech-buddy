// 登录纯逻辑测试：手机号/验证码格式、脱敏与本地登录态归一化。
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  AUTH_SCHEMA_VERSION,
  AUTH_STORAGE_KEY,
  PHONE_CODE_LENGTH,
  SMS_RESEND_MS,
  createPersistedAuth,
  isAuthUser,
  isValidPhone,
  isValidPhoneCode,
  maskPhone,
  normalizeAuthorizedNickname,
  normalizePersistedAuth
} from '../src/utils/auth.ts'

const sampleUser = {
  openid: 'openid-1',
  phone: '138****8000',
  phoneBound: true,
  loginMethods: ['wechat', 'phone'],
  nickname: '',
  avatar: '',
  nicknameConsent: true,
  lastLoginAt: 1_700_000_000_000
}

test('常量与云端契约一致', () => {
  assert.equal(AUTH_STORAGE_KEY, 'app:auth-state')
  assert.equal(PHONE_CODE_LENGTH, 6)
  assert.equal(SMS_RESEND_MS, 60 * 1000)
})

test('手机号仅接受大陆 11 位号段', () => {
  assert.equal(isValidPhone('13800138000'), true)
  assert.equal(isValidPhone('19912345678'), true)
  assert.equal(isValidPhone('12800138000'), false)
  assert.equal(isValidPhone('1380013800'), false)
  assert.equal(isValidPhone('138001380000'), false)
  assert.equal(isValidPhone('abc'), false)
})

test('验证码必须是 6 位数字', () => {
  assert.equal(isValidPhoneCode('123456'), true)
  assert.equal(isValidPhoneCode('000000'), true)
  assert.equal(isValidPhoneCode('12345'), false)
  assert.equal(isValidPhoneCode('1234567'), false)
  assert.equal(isValidPhoneCode('12a456'), false)
})

test('脱敏只保留前三位与后四位', () => {
  assert.equal(maskPhone('13800138000'), '138****8000')
  assert.equal(maskPhone('138****8000'), '138****8000')
  assert.equal(maskPhone(null), '')
})

test('isAuthUser 拒绝脏数据，避免误判已登录', () => {
  assert.equal(isAuthUser(sampleUser), true)
  assert.equal(isAuthUser(null), false)
  assert.equal(isAuthUser([]), false)
  assert.equal(isAuthUser({ ...sampleUser, openid: '' }), false)
  assert.equal(isAuthUser({ ...sampleUser, loginMethods: ['wechat', 'unknown'] }), false)
  assert.equal(isAuthUser({ ...sampleUser, lastLoginAt: 'now' }), false)
  assert.equal(isAuthUser({ ...sampleUser, nicknameConsent: 'yes' }), false)
  assert.equal(isAuthUser({ ...sampleUser, nicknameConsent: false }), true)
})

test('持久化快照可回读，坏 storage 回退未登录', () => {
  const saved = createPersistedAuth(sampleUser)
  assert.equal(saved.schemaVersion, AUTH_SCHEMA_VERSION)
  assert.deepEqual(normalizePersistedAuth(saved)?.user, sampleUser)
  assert.equal(normalizePersistedAuth({ schemaVersion: '9.0.0', user: 'bad' }), null)
  assert.equal(normalizePersistedAuth(''), null)
  // 旧数据缺版本号时按当前版本兼容，而不是丢弃账户
  assert.equal(normalizePersistedAuth({ user: sampleUser })?.schemaVersion, AUTH_SCHEMA_VERSION)
})

test('授权昵称归一化：真实昵称保留，匿名占位与非法输入一律视为未获取到', () => {
  assert.equal(normalizeAuthorizedNickname('  小面试备考者  '), '小面试备考者')
  assert.equal(normalizeAuthorizedNickname('微信用户'), '')
  assert.equal(normalizeAuthorizedNickname('WeChat User'), '')
  assert.equal(normalizeAuthorizedNickname('  '), '')
  assert.equal(normalizeAuthorizedNickname(null), '')
  assert.equal(normalizeAuthorizedNickname(123), '')
})
