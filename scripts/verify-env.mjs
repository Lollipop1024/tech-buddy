// verify-env.mjs —— 开发环境自检（无需安装依赖）
// 覆盖：结构完整性、安全模型、架构边界、前后端契约、源码一致性、语法。
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'

const ROOT = process.cwd()
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')
const exists = (f) => fs.existsSync(path.join(ROOT, f))

function walk(dir, exts = ['.ts', '.tsx', '.js', '.cjs']) {
  const out = []
  const full = path.join(ROOT, dir)
  if (!fs.existsSync(full)) return out
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(p, exts))
    else if (exts.some((e) => entry.name.endsWith(e))) out.push(p)
  }
  return out
}

let ok = true
function assert(label, condition, detail = '') {
  console.log(`${condition ? 'OK  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`)
  if (!condition) ok = false
}

console.log('node:', process.version)
try {
  console.log('npm:', execSync('npm -v').toString().trim())
} catch {
  console.log('npm: (unavailable)')
}

// —— 结构完整性 ——
const required = [
  'package.json',
  'tsconfig.json',
  'config/index.ts',
  'src/app.config.ts',
  'src/app.tsx',
  'src/index.html',
  'src/pages/mine/index.tsx',
  'src/components/AdminGate.tsx',
  'src/services/cloud.ts',
  'src/services/admin.api.ts',
  'src/types/domain.ts',
  'src/types/admin.ts',
  'src/types/index.ts',
  'src/hooks/useAdmin.ts',
  'cloudfunctions/admin/index.js',
  'cloudfunctions/admin/package.json',
  'cloudfunctions/admin/parse-handler.cjs',
  'cloudfunctions/admin/parser-core.cjs',
  'cloudfunctions/admin/actions/document.js',
  'cloudfunctions/admin/actions/question.js',
  'scripts/parser-core.cjs',
  'scripts/parser-core.mjs',
  'scripts/sync-parser.mjs',
  'scripts/verify-parsing.mjs',
  'scripts/parse-md.mjs',
  'tests/parser-core.test.mjs',
  'tests/parse-handler.test.mjs',
  'tests/schema-contract.test.mjs'
]
for (const f of required) assert(`exists ${f}`, exists(f))

let pkg = {}
try {
  pkg = JSON.parse(read('package.json'))
  assert('package.json is valid JSON', true)
} catch (e) {
  assert('package.json is valid JSON', false, e.message)
}

// —— 架构边界（§3 / 审查项 #1 #4 #5 #7 #9 #10）——
const srcFiles = walk('src')
const srcText = srcFiles.map((f) => read(f)).join('\n')
assert('全项目无 HTTP /api/ 与 Taro.request（调用范式统一）', !/\/api\/|Taro\.request/.test(srcText))
const callFiles = srcFiles.filter((f) => read(f).includes('callFunction'))
assert(
  '仅 services/cloud.ts 调用云函数',
  callFiles.length === 1 && callFiles[0].replace(/\\/g, '/').endsWith('src/services/cloud.ts')
)
// 原断言扫描全 src，会把「头像上传」误判为违规。
// 二者性质不同：头像二进制由 Taro 标准能力直传云存储（src/services/user.ts，带失败降级）；
// 题库文档上传必须经云函数（下方 documentActions 断言已单独校验 ctx.cloud.uploadFile）。
// 因此把断言精确化为「除头像专用服务外，前端不得直连云存储上传」。
const directUploadFiles = srcFiles.filter((f) => read(f).includes('Taro.cloud.uploadFile'))
const illegalUploadFiles = directUploadFiles.filter(
  (f) => !f.replace(/\\/g, '/').endsWith('src/services/user.ts')
)
assert(
  '前端不再直连云存储上传（头像专用服务除外）',
  illegalUploadFiles.length === 0,
  illegalUploadFiles.length ? illegalUploadFiles.join(', ') : ''
)
assert(
  '头像上传是唯一白名单且具备失败降级',
  directUploadFiles.length === 1 &&
    read('src/services/user.ts').includes('return tempPath')
)
assert('无 @/types/interview 残留引用（类型统一出口）', !srcText.includes('@/types/interview'))
assert('前端代码包不含管理员白名单', !srcText.includes('ADMIN_OPENIDS'))

const componentText = walk('src/components').map((f) => read(f)).join('\n')
assert('组件层不直接调用后端', !/callCloud|callFunction|Taro\.request/.test(componentText))
const storeText = walk('src/store').map((f) => read(f)).join('\n')
assert('Zustand store 层不混入 useReducer / 后端调用', !/useReducer|callCloud|callFunction/.test(storeText))

const adminPages = walk('src/pages/admin').map((f) => read(f)).join('\n')
assert('admin 页无重复权限重定向（统一 AdminGate）', !adminPages.includes('reLaunch'))
assert('admin 页均使用 AdminGate', (adminPages.match(/AdminGate/g) || []).length >= 3)

const appConfig = read('src/app.config.ts')
assert('「我的」页已登记路由与 tabBar', appConfig.includes('pages/mine/index'))
assert(
  '管理台已独立分包（主包路由表不列 admin）',
  appConfig.includes('subPackages') && !/pages:\s*\[[^\]]*pages\/admin/.test(appConfig)
)

assert(
  '无引用占位已清理',
  !exists('src/hooks/useCountdown.ts') &&
    !exists('src/utils/format.ts') &&
    !exists('src/types/interview.ts') &&
    !exists('src/services/request.ts')
)

// —— H5 构建入口与 Taro 4.3.2 一致性 ——
// 实测：4.3.2 在 Windows 下 vite-h5-entry 的入口 id 比较仍不命中，
// 需保留最小 resolveId 兼容插件；但 transform 路径归一化已不再需要。
const htmlEntry = read('src/index.html')
assert(
  'H5 入口显式声明正斜杠 /app.config.ts',
  htmlEntry.includes('src="/app.config.ts"') && htmlEntry.includes('id="app"')
)
const taroConfig = read('config/index.ts')
assert(
  '兼容层已最小化（仅 resolveId，无 transform 路径 hack）',
  taroConfig.includes('taro-h5-entry-fix') &&
    !taroConfig.includes('taro-windows-entry-fix') &&
    !taroConfig.includes('transform(code')
)
const taroPackages = Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }).filter(
  ([name]) => name.startsWith('@tarojs/') || name === 'babel-preset-taro'
)
assert(
  '所有 Taro 包均为 4.3.2',
  taroPackages.length >= 12 && taroPackages.every(([, version]) => version === '4.3.2')
)
assert(
  '废弃 Babel 兼容包已移除',
  !pkg.devDependencies?.['@babel/plugin-proposal-class-properties']
)
assert('babel.config.js 声明 framework', read('babel.config.js').includes("framework: 'react'"))
assert('@babel/preset-react 已安装', Boolean(pkg.devDependencies?.['@babel/preset-react']))

// —— 安全模型（§4.12.2 三层解耦）——
const useAdmin = read('src/hooks/useAdmin.ts')
assert('管理员布尔不落 storage / 不进 store', !/Storage|zustand/.test(useAdmin))
assert('每次 onShow 重新校验', useAdmin.includes('useDidShow'))

const cloudFn = read('cloudfunctions/admin/index.js')
assert('身份取自 getWXContext（不可伪造）', cloudFn.includes('getWXContext().OPENID'))
assert('非白名单 action 强制鉴权', cloudFn.includes('!isAdmin()') && cloudFn.includes('PUBLIC_ACTIONS'))
assert('DEV 开关由环境变量控制', cloudFn.includes('ADMIN_DEV_BYPASS'))
assert('parse action 已接入真实解析（无占位）', cloudFn.includes('handleParse') && !cloudFn.includes('placeholder'))

const questionActions = read('cloudfunctions/admin/actions/question.js')
assert('题目更新有字段白名单', questionActions.includes('QUESTION_PATCH_KEYS'))
assert('前台读题按 published 过滤', questionActions.includes("status: 'published'"))
const documentActions = read('cloudfunctions/admin/actions/document.js')
assert(
  '上传经云函数写入云存储（不再客户端直传）',
  documentActions.includes('ctx.cloud.uploadFile') && !documentActions.includes('filePath')
)

// —— 前后端契约与源码一致性（#3 #8）——
const coreSrc = fs.readFileSync(path.join(ROOT, 'scripts/parser-core.cjs'))
const coreMirror = fs.readFileSync(path.join(ROOT, 'cloudfunctions/admin/parser-core.cjs'))
assert('解析核心源码与云函数副本一致', coreSrc.equals(coreMirror))
assert('QUESTION_SCHEMA 契约存在', coreSrc.toString().includes('QUESTION_SCHEMA'))
assert(
  '部署/测试前自动同步解析源码',
  /sync-parser/.test(pkg.scripts?.pretest || '') &&
    /sync-parser/.test(pkg.scripts?.['predeploy:admin'] || '')
)

const legacy = ['getOpenid', 'documentManager', 'updateQuestion', 'parseOnUpload']
assert('旧云函数已清理', legacy.every((d) => !exists(`cloudfunctions/${d}/index.js`)))

for (const f of [
  'cloudfunctions/admin/index.js',
  'cloudfunctions/admin/parse-handler.cjs',
  'cloudfunctions/admin/parser-core.cjs',
  'cloudfunctions/admin/actions/document.js',
  'cloudfunctions/admin/actions/question.js'
]) {
  try {
    execSync(`node --check ${f}`, { stdio: 'pipe' })
    assert(`语法 ${f}`, true)
  } catch (e) {
    assert(`语法 ${f}`, false, (e.stderr?.toString() || e.message).trim())
  }
}

console.log('env ADMIN_DEV_BYPASS:', process.env.ADMIN_DEV_BYPASS === '1' ? 'ON (dev)' : 'OFF')
console.log('env ADMIN_OPENID:', process.env.ADMIN_OPENID ? 'set' : 'not set')

console.log(ok ? '\nENV CHECK PASSED' : '\nENV CHECK FAILED')
process.exit(ok ? 0 : 1)
