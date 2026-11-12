// 编辑资料契约测试：保证校验规则、弹窗字段与页面接入不会被后续改动破坏。
// 与仓库其它测试一致，使用 node:test + node:assert/strict，纯静态读取源码。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('编辑资料：校验规则与字段上限正确', () => {
  const util = read('src/utils/profile.ts')
  assert.match(util, /PROFILE_LIMITS/, '缺少 PROFILE_LIMITS 常量')
  assert.match(util, /nicknameMax:\s*20/, '昵称上限应为 20')
  assert.match(util, /signatureMax:\s*50/, '签名上限应为 50')
  assert.match(util, /export function validateProfile/, '缺少 validateProfile')
  assert.match(util, /生日不能晚于今天/, '生日不应晚于今天')
  assert.match(util, /昵称不能为空/, '昵称必填校验缺失')
})

test('编辑资料：弹窗覆盖全部字段与保存/取消', () => {
  const modal = read('src/components/profile/EditProfileModal.tsx')
  for (const field of ['昵称', '性别', '生日', '个性签名', '更换头像']) {
    assert.ok(modal.includes(field), `编辑弹窗缺少字段：${field}`)
  }
  assert.ok(modal.includes('onSave'), '弹窗缺少保存回调')
  assert.ok(modal.includes('onCancel'), '弹窗缺少取消回调')
  assert.ok(modal.includes('validateProfile'), '保存前未做校验')
})

test('编辑资料：我的页已接入弹窗与资料 store', () => {
  const mine = read('src/pages/mine/index.tsx')
  assert.ok(mine.includes("import EditProfileModal"), '我的页未引入 EditProfileModal')
  assert.ok(mine.includes('handleSaveProfile'), '我的页缺少保存处理函数')
  assert.ok(mine.includes('updateProfile'), '保存未写入 store')

  const store = read('src/store/user.ts')
  assert.ok(store.includes('updateProfile'), 'store 缺少 updateProfile')
  assert.ok(store.includes('hydrateProfile'), 'store 缺少 hydrateProfile（本地持久化恢复）')
})
