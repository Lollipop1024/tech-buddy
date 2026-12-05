// 登录与同步绑定链路守卫：防止后续改动把「未登录拦截 / 登录后立即绑定」拆断。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('同步调度以登录态为硬前提，未登录不发起云端请求', () => {
  const store = read('src/store/sync.ts')
  assert.match(store, /useAuthStore\.getState\(\)\.user[\s\S]{0,80}'请先登录后再同步'/, 'syncNow 未拦截未登录')
  assert.match(store, /checkAutoSync[\s\S]{0,300}useAuthStore\.getState\(\)\.user/, '自动同步未检查登录态')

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

test('微信昵称从授权弹窗到云端保存、再到界面展示的链路完整', () => {
  const page = read('src/pages/login/index.tsx')
  assert.match(page, /requestWechatNickname\(\)/, '登录按钮未拉起昵称授权')
  assert.match(page, /profileStage === 'confirm'/, '缺少昵称确认步骤')
  assert.match(page, /type='nickname'/, '确认步骤缺少可编辑昵称输入框')
  assert.match(page, /handleConfirmNickname[\s\S]{0,300}signInWithWechat\(nickname\)/, '确认后未提交登录')
  assert.match(page, /NICKNAME_HINTS\[auth\.reason\]/, '授权失败未给出手动输入提示')

  const service = read('src/services/auth.ts')
  assert.match(service, /getUserProfile\(\{ desc: '用于展示你的微信昵称，便于识别账户' \}\)/, '授权弹窗缺少用途说明')
  assert.match(service, /normalizeAuthorizedNickname/, '未过滤微信匿名昵称')
  assert.match(service, /callCloud<LoginResult>\('login', \{ code, nickname \}\)/, '服务层未把昵称放进 login 入参')

  const store = read('src/store/auth.ts')
  assert.match(store, /loginWithWechat\(code, nickname\.trim\(\)\)/, 'store 未把昵称传给服务层')

  const cloud = read('cloudfunctions/admin/actions/auth.js')
  assert.match(cloud, /sanitizeNickname\(extra\.nickname\)/, '云端未保存昵称')
  assert.ok(!/collection\.add\(\{ data: (user|record|payload) \}\)/.test(cloud), '云端仍存在会触发 -502001 的 add 回退')

  const mine = read('src/pages/mine/index.tsx')
  assert.match(mine, /isLoggedIn && user\?\.nickname \? user\.nickname/, '我的页未展示微信昵称')
})

test('登录态持久化并镜像 openid，退出不清本机用户态', () => {
  const store = read('src/store/auth.ts')
  assert.ok(store.includes("AUTH_STORAGE_KEY"), '登录态未持久化')
  assert.match(store, /setOpenid\(user\.openid\)/, '未镜像 openid 到资料 store')
  assert.match(store, /setOpenid\(null\)/, '退出时未清除 openid')
  assert.match(store, /logout[\s\S]{0,500}user: null/, '退出时未清空内存登录态')
})

test('我的页未登录时给出引导且禁用自动同步开关', () => {
  const page = read('src/pages/mine/index.tsx')
  assert.match(page, /disabled=\{!isLoggedIn\}/, '自动同步开关未禁用')
  assert.match(page, /登录并同步/, '未登录缺少登录入口')
  assert.match(page, /'登录后同步'/, '未登录时同步按钮未转为登录入口')
})
