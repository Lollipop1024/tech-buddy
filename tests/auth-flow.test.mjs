// 登录与同步绑定链路守卫：防止后续改动把「未登录拦截 / 登录后立即绑定」拆断。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('同步调度以登录态与昵称授权为双重前提', () => {
  const store = read('src/store/sync.ts')
  assert.match(store, /if \(!authUser\) return blocked\('请先登录后再同步'\)/, 'syncNow 未拦截未登录')
  assert.match(store, /if \(!authUser\.nicknameConsent\) return blocked\('请授权昵称后再同步'\)/, 'syncNow 未拦截未授权昵称')
  assert.match(store, /checkAutoSync[\s\S]{0,300}authUser\.nicknameConsent/, '自动同步未检查昵称授权')

  const scheduler = read('src/hooks/useSyncScheduler.ts')
  assert.ok(!scheduler.includes('checkAdmin'), '调度器不应再用管理员探测冒充登录态')
  assert.ok(scheduler.includes('hydrateAuth()'), '调度器未恢复登录态')
})

test('登录成功后立即把本机暂存态与云端账户绑定', () => {
  const page = read('src/pages/login/index.tsx')
  assert.match(page, /const finishLogin[\s\S]{0,500}syncNow\(\)/, '登录页未触发首次同步')
  assert.match(page, /signInWithWechat[\s\S]{0,300}finishLogin\(\)/, '微信登录未走统一收尾')
  assert.match(page, /signInWithPhone[\s\S]{0,300}finishLogin\(\)/, '手机号登录未走统一收尾')
})

test('微信昵称从官方确认弹窗到云端保存、再到界面展示的链路完整', () => {
  const page = read('src/pages/login/index.tsx')
  assert.ok(!page.includes('requestWechatNickname'), '不应再调用已回收的 getUserProfile')
  assert.match(page, /profileStage === 'confirm'/, '缺少昵称确认步骤')
  assert.match(page, /type='nickname'/, '确认步骤缺少可编辑昵称输入框')
  assert.match(page, /normalizeAuthorizedNickname\(nickname\)/, '未过滤微信匿名昵称')
  assert.match(page, /signInWithWechat\(approved, true\)/, '同意后未以 nicknameConsent=true 登录')
  assert.match(page, /signInWithWechat\('', false\)/, '跳过后未以 nicknameConsent=false 登录')
  assert.match(page, /handleSkipNickname/, '缺少跳过入口')

  const service = read('src/services/auth.ts')
  assert.ok(!service.includes('getUserProfile'), '服务层仍调用已回收的 getUserProfile')
  assert.match(service, /callCloud<LoginResult>\('login', \{ code, nickname, nicknameConsent \}\)/, '服务层未把授权状态放进 login 入参')

  const store = read('src/store/auth.ts')
  assert.match(store, /loginWithWechat\(code, nickname\.trim\(\), nicknameConsent\)/, 'store 未把授权状态传给服务层')

  const cloud = read('cloudfunctions/admin/actions/auth.js')
  assert.match(cloud, /sanitizeNickname\(extra\.nickname\)/, '云端未保存昵称')
  assert.match(cloud, /nicknameConsent: event\.nicknameConsent === false \? false : true/, '云端未记录昵称授权状态')
  assert.ok(!/collection\.add\(\{ data: (user|record|payload) \}\)/.test(cloud), '云端仍存在会触发 -502001 的 add 回退')

  const mine = read('src/pages/mine/index.tsx')
  assert.match(mine, /isLoggedIn && user\?\.nickname \? user\.nickname/, '我的页未展示微信昵称')
  assert.match(mine, /canSync = isLoggedIn && Boolean\(user\?\.nicknameConsent\)/, '我的页未区分昵称授权状态')
  assert.match(mine, /授权昵称并同步/, '我的页缺少补授权入口')
})

test('云端同步读写以 nicknameConsent 为守卫，防止绕过客户端', () => {
  const cloud = read('cloudfunctions/admin/actions/user-state.js')
  assert.match(cloud, /nicknameConsent !== false/, '云端未拦截跳过昵称授权的账户')
  assert.match(cloud, /'请授权昵称后再同步'/, '云端未给出可操作的授权提示')
})

test('登录态持久化并镜像 openid，退出不清本机用户态', () => {
  const store = read('src/store/auth.ts')
  assert.ok(store.includes("AUTH_STORAGE_KEY"), '登录态未持久化')
  assert.match(store, /setOpenid\(user\.openid\)/, '未镜像 openid 到资料 store')
  assert.match(store, /setOpenid\(null\)/, '退出时未清除 openid')
  assert.match(store, /logout[\s\S]{0,500}user: null/, '退出时未清空内存登录态')
})

test('我的页未登录或未授权昵称时给出引导且禁用自动同步开关', () => {
  const page = read('src/pages/mine/index.tsx')
  assert.match(page, /disabled=\{!canSync\}/, '自动同步开关未同时检查登录与昵称授权')
  assert.match(page, /登录并同步/, '未登录缺少登录入口')
  assert.match(page, /'登录后同步'/, '未登录时同步按钮未转为登录入口')
  assert.match(page, /canSync \? '立即同步' : '登录后同步'/, '未授权昵称时同步按钮未转为引导入口')
})
