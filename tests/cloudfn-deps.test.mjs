// 云函数依赖与部署前置检查契约。
//
// 背景：客户端报 `errCode: -504002 functions execute fail` 有两种成因，端上无法区分：
// 1. 加载期失败——云端依赖缺失/版本不兼容，函数没跑起来，控制台也没有业务日志；
// 2. 执行期失败——函数跑起来了但业务逻辑抛错。
// 本文件锁定「加载期失败」这一类的前置防线，避免同样的问题反复上线。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

const adminPkg = JSON.parse(read('cloudfunctions/admin/package.json'))

test('云函数依赖使用精确版本，不含浮动版本', () => {
  // 浮动版本（^ / ~ / latest / *）会让云端每次部署解析到不同的包，
  // 可能拉到与函数运行时（Node 12/16）不兼容的版本，在加载期直接崩溃。
  for (const [name, range] of Object.entries(adminPkg.dependencies || {})) {
    assert.ok(
      !/^[\^~*]/.test(range) && range !== 'latest' && !range.includes('||'),
      `依赖 ${name} 使用了浮动版本 "${range}"，应锁定为精确版本`
    )
  }
})

test('云函数依赖声明完整（wx-server-sdk 与 nodemailer 都在）', () => {
  // wx-server-sdk 缺失会直接导致 -504002；nodemailer 缺失会让反馈邮件静默失效。
  assert.ok(adminPkg.dependencies['wx-server-sdk'], '缺少 wx-server-sdk 依赖')
  assert.ok(adminPkg.dependencies['nodemailer'], '缺少 nodemailer 依赖')
})

test('package-lock.json 已提交，保证云端安装可复现', () => {
  assert.ok(
    fs.existsSync(path.join(root, 'cloudfunctions/admin/package-lock.json')),
    '缺少 lock 文件，云端每次部署都可能装到不同版本'
  )
})

test('部署前置检查脚本存在且覆盖关键检查项', () => {
  const source = read('scripts/check-cloudfn-deps.mjs')
  assert.ok(source.includes('isFloating'), '未检查浮动版本')
  assert.ok(source.includes('package-lock.json'), '未检查 lock 文件')
  assert.ok(source.includes("require(path.join(ADMIN, 'index.js'))"), '未模拟加载云函数入口')
  assert.ok(source.includes('process.exit(1)'), '检查未通过时未返回非零退出码')
})

test('package.json 暴露 check:cloudfn 脚本', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.ok(pkg.scripts['check:cloudfn'], '缺少 check:cloudfn 脚本')
})

test('云函数入口无加载期会崩的语法与顶层依赖问题', () => {
  // 顶层 require 必须在 package.json 依赖里，否则云端加载即崩。
  const index = read('cloudfunctions/admin/index.js')
  const requires = [...index.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1])
  for (const spec of requires) {
    if (spec.startsWith('.')) continue
    assert.ok(
      adminPkg.dependencies?.[spec],
      `index.js 顶层依赖 ${spec} 未在 package.json 声明，云端加载会抛 Cannot find module`
    )
  }
})
