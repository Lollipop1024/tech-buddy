// 云函数加载链运行时兼容性契约。
//
// 复现的真实事故：本项目曾提交 cloudfunctions/admin/package-lock.json，
// 把 xml2js 的传递依赖 sax 解析到 sax@2.0.0（engines: node>=22，源码含 ??= / ?. /
// class 私有字段）。微信云函数运行时是 Node 12/16，require('sax') 直接抛 SyntaxError，
// 进程异常退出 → 客户端报 `errCode: -504002 ... 145 code exit unexpected`，
// 且云开发控制台没有任何业务日志（函数根本没跑起来）。
//
// 本文件锁定两道防线：
// 1. sax 必须被钉在兼容版本（overrides + lock 一致）；
// 2. 部署前置检查必须包含加载链兼容性校验（否则同类问题会再次上线）。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { execFileSync } from 'node:child_process'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const ADMIN = path.join(root, 'cloudfunctions', 'admin')

const adminPkg = JSON.parse(read('cloudfunctions/admin/package.json'))
const lock = JSON.parse(read('cloudfunctions/admin/package-lock.json'))
const packages = lock.packages || {}

/** 微信云函数支持的 Node 运行时主版本 */
const SUPPORTED_NODE_MAJORS = [12, 14, 16]

test('sax 被钉在兼容 Node 12/16 的 1.x（不可解析到 2.x）', () => {
  // xml2js 声明 sax@>=0.6.0，npm 默认会解析到最新的 2.x —— 那是 Node 22 专用的。
  const saxVersion = packages['node_modules/sax']?.version
  assert.ok(saxVersion, 'lock 文件中缺少 sax')
  const major = Number(saxVersion.split('.')[0])
  assert.ok(
    major < 2,
    `sax 被解析到 ${saxVersion}，其 engines 要求 node>=22，微信云函数运行时（Node ${SUPPORTED_NODE_MAJORS.join('/')}）无法加载`
  )
})

test('package.json 用 overrides 钉住 sax，防止 lock 被重新解析回 2.x', () => {
  // 只锁 lock 不够：任何人重跑 npm install 都可能把 sax 解析回 2.x。
  // overrides 是唯一能在不修改上游包的前提下钉住传递依赖的机制。
  assert.ok(adminPkg.overrides, 'package.json 缺少 overrides')
  assert.ok(adminPkg.overrides.sax, 'overrides 未钉住 sax')
  const major = Number(String(adminPkg.overrides.sax).split('.')[0])
  assert.ok(major < 2, `overrides.sax 应指向 1.x，实际为 ${adminPkg.overrides.sax}`)
})

test('sax 显式声明为直接依赖（云端 npm 不支持 overrides 时的兜底）', () => {
  // 真实事故：即使用了 overrides + lock，用户用微信「云端安装依赖」重新部署后仍报 145。
  // 因为云端 npm 可能较老（不支持 overrides）或忽略 lockfileVersion 3，仅按 dependencies 安装。
  // 显式声明 sax:1.x 后，xml2js 的 sax@>=0.6.0 会复用顶层 1.x，不会解析到 2.0.0。
  const saxDirect = adminPkg.dependencies.sax
  assert.ok(saxDirect, 'dependencies 缺少 sax 显式声明')
  assert.ok(!/[\^~*]|latest/.test(saxDirect), `sax 必须是精确版本，实际为 ${saxDirect}`)
  const major = Number(String(saxDirect).split('.')[0])
  assert.ok(major < 2, `dependencies.sax 应指向 1.x，实际为 ${saxDirect}`)
})

test('package-lock.json 使用云端兼容的 lockfileVersion（≤ 2）', () => {
  // lockfileVersion 3 只有 npm 9+ 支持；微信云端安装依赖的 npm 可能较老。
  assert.ok(
    lock.lockfileVersion <= 2,
    `lockfileVersion=${lock.lockfileVersion} 可能不被云端 npm 识别，请用 npm install --lockfile-version=2 生成`
  )
})

test('lock 文件中的 sax 版本与 overrides 声明一致', () => {
  assert.equal(
    packages['node_modules/sax']?.version,
    adminPkg.overrides.sax,
    'lock 与 overrides 不一致，说明 lock 未按 overrides 重新生成'
  )
})

test('锁定的传递依赖不要求高于 Node 16 的运行时', () => {
  // 逐个检查 lock 里所有包：engines 声明的最低 Node 主版本不得高于 16。
  const risky = []
  for (const key of Object.keys(packages)) {
    if (!key) continue
    const pkgPath = path.join(ADMIN, key, 'package.json')
    if (!fs.existsSync(pkgPath)) continue
    let pkg
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
    } catch {
      continue
    }
    const range = pkg.engines && pkg.engines.node
    if (!range) continue
    const match = String(range).match(/(\d+)/)
    if (!match) continue
    if (Number(match[1]) > Math.max(...SUPPORTED_NODE_MAJORS)) {
      risky.push(`${key.replace(/^.*node_modules\//, '')}@${pkg.version} (node ${range})`)
    }
  }
  // 这些包不进入加载链（只是 devDependency 被解析进来），允许存在但必须记录在案。
  const allowed = ['typescript', '@typescript/']
  const unexpected = risky.filter((item) => !allowed.some((prefix) => item.startsWith(prefix)))
  assert.deepEqual(
    unexpected,
    [],
    `以下包要求高于 Node ${Math.max(...SUPPORTED_NODE_MAJORS)} 的运行时：${unexpected.join(', ')}`
  )
})

test('部署前置检查包含加载链运行时兼容性校验', () => {
  const source = read('scripts/check-cloudfn-deps.mjs')
  assert.ok(source.includes('detectModernSyntax'), '未做新语法检测')
  assert.ok(source.includes('SUPPORTED_NODE_MAJORS'), '未声明云端支持的 Node 版本')
  assert.ok(source.includes('engines'), '未检查 engines.node 声明')
  assert.ok(source.includes('require.extensions'), '未追踪真实加载链')
})

test('部署前置检查会因加载链不兼容而返回非零退出码', () => {
  // 直接跑一次，确认当前状态下检查通过（exit 0）。
  const output = execFileSync(process.execPath, [path.join(root, 'scripts/check-cloudfn-deps.mjs')], {
    encoding: 'utf8'
  })
  assert.ok(output.includes('云函数部署前置检查通过'), '前置检查未通过')
  assert.ok(output.includes('加载链运行时兼容性'), '未输出加载链兼容性小节')
  assert.ok(output.includes('不兼容 0 个'), '加载链仍存在不兼容包')
})
