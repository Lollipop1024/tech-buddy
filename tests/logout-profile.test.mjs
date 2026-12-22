// 退出登录的昵称/头像处理契约：撤回账户镜像，避免残留用户信息。
//
// 复现的真实问题：登录时 applyUser 把微信昵称/头像镜像写入 user:profile 并持久化，
// 退出登录只清登录态与 openid，镜像不撤——「我的」页未登录分支显示 profile.nickname，
// 微信昵称在退出后仍然残留显示。
//
// 修复：user store 增加账户镜像通道（applyAccountProfile / revokeAccountProfile），
// 来源标记区分「登录带入」与「用户手动编辑」——退出只撤镜像，手动编辑的资料保留。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('user store 提供账户镜像通道：写入打标记、撤回回退默认', () => {
  const store = read('src/store/user.ts')
  assert.ok(store.includes('applyAccountProfile'), '缺少账户镜像写入方法')
  assert.ok(store.includes('revokeAccountProfile'), '缺少账户镜像撤回方法')
  assert.ok(store.includes('nicknameFromAccount'), '昵称缺少来源标记')
  assert.ok(store.includes('avatarFromAccount'), '头像缺少来源标记')
  // 撤回时回退到默认值，而不是置空
  const revoke = store.match(/function revokeAccountMirror[\s\S]*?\n\}/)?.[0] ?? ''
  assert.ok(revoke.includes('DEFAULT_PROFILE.nickname'), '撤回昵称应回退默认值')
  assert.ok(revoke.includes('DEFAULT_PROFILE.avatar'), '撤回头像应回退默认值')
})

test('手动编辑清除镜像标记：退出登录不会抹掉用户自己设置的昵称', () => {
  const store = read('src/store/user.ts')
  const update = store.match(/updateProfile: \(patch\) => \{[\s\S]*?\n  \},/)?.[0] ?? ''
  assert.ok(update, '缺少 updateProfile 实现')
  assert.ok(
    /'nickname' in patch\)[\s\S]{0,120}delete next\.nicknameFromAccount/.test(update),
    '手动改昵称未清除镜像标记，退出会把用户昵称抹成默认值'
  )
  assert.ok(
    /'avatar' in patch\)[\s\S]{0,120}delete next\.avatarFromAccount/.test(update),
    '手动改头像未清除镜像标记'
  )
})

test('登录走镜像通道，退出登录撤回镜像并清 openid', () => {
  const auth = read('src/store/auth.ts')
  // 登录时不再直接 updateProfile，而是走 applyAccountProfile
  assert.ok(auth.includes('profileStore.applyAccountProfile'), '登录未走账户镜像通道')
  assert.ok(!/profileStore\.updateProfile\(\{[\s\S]*?nickname/.test(auth), '登录仍直接写资料，退出后将无法区分来源')
  // 退出时撤回镜像
  const logout = auth.match(/logout: \(\) => \{[\s\S]*?\n    \},/)?.[0] ?? ''
  assert.ok(logout.includes('revokeAccountProfile'), '退出登录未撤回账户镜像')
  assert.ok(logout.includes('setOpenid(null)'), '退出登录未清 openid')
})

test('我的页未登录分支显示回退后的资料，不残留微信昵称', () => {
  const mine = read('src/pages/mine/index.tsx')
  assert.match(
    mine,
    /isLoggedIn && user\?\.nickname \? user\.nickname : \(profile\.nickname \|\| '面试备考者'\)/,
    '未登录显示分支缺失，退出后将无法回退到默认昵称'
  )
  assert.match(mine, /profile\.avatar \|\| asset\('default_avatar\.gif'\)/, '头像回退默认缺失')
})

test('退出登录确认弹窗明确说明昵称处理', () => {
  const mine = read('src/pages/mine/index.tsx')
  assert.match(mine, /退出后本机数据仍会保留/, '退出弹窗未说明本机数据保留')
})
