'use strict'
/**
 * 云函数部署前置检查：验证 admin 云函数在云端能否被成功加载。
 *
 * 为什么需要这个检查：
 * 客户端看到的 `errCode: -504002 functions execute fail` 有两种截然不同的成因，
 * 但端上无法区分：
 * 1. **加载期失败**——云端 npm 依赖缺失或版本不兼容，函数根本没跑起来，
 *    云开发控制台也不会产生业务日志；
 * 2. **执行期失败**——函数跑起来了但业务逻辑抛错，控制台有日志。
 * 本脚本在本地模拟云端加载（第 1 类），把问题挡在部署之前。
 *
 * 检查项：
 * 1. 依赖声明必须是精确版本（不含 ^ / ~ / latest / *）：云端每次部署按声明解析，
 *    浮动版本可能拉到与函数运行时不兼容的包，加载期直接崩。
 * 2. package-lock.json 必须提交：让云端安装结果可复现。
 *    **但 lock 也可能把不兼容版本钉死** —— 见第 4 项。
 * 3. 本地安装的依赖必须能加载（模拟云端 require 入口）。
 * 4. **加载链上的包必须与云端 Node 运行时兼容**：微信云函数运行时是 Node 12 / 16，
 *    而某些包（如 sax@2.x，engines 要求 node>=22）使用了 ??= / ?. / class 私有字段
 *    等新语法，在旧运行时上 require 即抛 SyntaxError，进程异常退出，
 *    客户端表现为 `145 code exit unexpected`。这是本检查最重要的一项。
 *
 * 用法：node scripts/check-cloudfn-deps.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const ADMIN = path.join(ROOT, 'cloudfunctions', 'admin')

/** 微信云函数支持的 Node 运行时主版本 */
const SUPPORTED_NODE_MAJORS = [12, 14, 16]

/** 加载链上允许出现的最高 Node 主版本 */
const MAX_NODE_MAJOR = Math.max(...SUPPORTED_NODE_MAJORS)

const problems = []
const warnings = []

/**
 * 判断版本声明是否为浮动版本。
 * @param {string} range - package.json 中的版本声明
 * @returns {boolean} 是否为浮动版本
 */
function isFloating(range) {
  return /^[\^~*]|latest|\|\|/.test(String(range))
}

/**
 * 从 engines.node 声明中解析最低 Node 主版本。
 * @param {string} range - engines.node 的取值，如 ">=16.20.0"
 * @returns {number|null} 最低主版本；无法解析时返回 null
 */
function parseMinNodeMajor(range) {
  const match = String(range ?? '').match(/(\d+)/)
  return match ? Number(match[1]) : null
}

/**
 * 扫描包入口源码里的新语法特征（这些语法在 Node 12/16 上是 SyntaxError）。
 * @param {string} filePath - 包入口文件路径
 * @returns {string[]} 命中的新语法名称
 */
function detectModernSyntax(filePath) {
  const src = fs.readFileSync(filePath, 'utf8')
  const features = [
    { name: '??= 逻辑赋值', re: /\?\?=/ },
    { name: '||= 逻辑赋值', re: /\|\|=/ },
    { name: '&&= 逻辑赋值', re: /&&=/ },
    { name: '?. 可选链', re: /\?\./ },
    { name: '?? 空值合并', re: /\?\?/ },
    { name: 'class 私有字段', re: /#[a-zA-Z_]\w*\s*[=;(]/ },
    { name: 'static 初始化块', re: /static\s*\{/ },
    { name: 'Object.hasOwn', re: /Object\.hasOwn/ },
    { name: 'Array.prototype.at', re: /\.at\(/ },
    { name: 'structuredClone', re: /structuredClone/ }
  ]
  return features.filter((feature) => feature.re.test(src)).map((feature) => feature.name)
}

// ---- 检查 1：依赖声明必须是精确版本 ----
const pkgPath = path.join(ADMIN, 'package.json')
if (!fs.existsSync(pkgPath)) {
  console.error('未找到 cloudfunctions/admin/package.json')
  process.exit(1)
}
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
const deps = pkg.dependencies || {}
console.log('=== 依赖声明 ===')
for (const [name, range] of Object.entries(deps)) {
  if (isFloating(range)) {
    problems.push(`依赖 ${name} 使用浮动版本 "${range}"，云端每次部署可能解析到不兼容的包，改为精确版本`)
    console.log(`  FAIL ${name} = ${range}（浮动）`)
  } else {
    console.log(`  OK   ${name} = ${range}`)
  }
}
if (!Object.keys(deps).length) {
  console.log('  (无运行时依赖)')
}

// ---- 检查 2：lock 文件必须提交 ----
const lockPath = path.join(ADMIN, 'package-lock.json')
console.log('\n=== lock 文件 ===')
if (!fs.existsSync(lockPath)) {
  problems.push('缺少 package-lock.json，云端安装结果不可复现；请在 cloudfunctions/admin 下执行 npm install 后提交 lock')
  console.log('  FAIL package-lock.json 缺失')
} else {
  console.log('  OK   package-lock.json 存在')
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  // 微信「云端安装依赖」的 npm 版本可能较老：不支持 overrides，或不认 lockfileVersion 3。
  // 因此 lock 必须是较老的 npm 也能读的版本（2 或 1），且 sax 必须在 lock 里被钉为 1.x。
  if (lock.lockfileVersion > 2) {
    problems.push(
      `package-lock.json 的 lockfileVersion=${lock.lockfileVersion}，云端较老的 npm 可能不识别；` +
      `请用 npm install --lockfile-version=2 重新生成`
    )
    console.log(`  FAIL lockfileVersion=${lock.lockfileVersion}（应 ≤ 2）`)
  } else {
    console.log(`  OK   lockfileVersion=${lock.lockfileVersion}`)
  }
  const saxInLock = (lock.packages || {})['node_modules/sax']
  if (!saxInLock || Number(String(saxInLock.version).split('.')[0]) >= 2) {
    problems.push(
      `package-lock.json 中 sax 未被钉在 1.x（当前 ${saxInLock?.version ?? '缺失'}）；` +
      `sax@2.x 要求 node>=22，Node 16 云函数冷启动会报 145 code exit unexpected`
    )
    console.log(`  FAIL lock sax=${saxInLock?.version ?? '缺失'}（应 1.x）`)
  } else {
    console.log(`  OK   lock sax=${saxInLock.version}`)
  }
}

// 直接依赖必须显式声明 sax@1.x：云端 npm 即使不支持 overrides 也能按 dependencies 装到兼容版本。
console.log('\n=== 关键传递依赖显式钉版 ===')
const saxDirect = deps.sax
if (!saxDirect || isFloating(saxDirect) || Number(String(saxDirect).split('.')[0]) >= 2) {
  problems.push(
    `dependencies 未显式声明 sax:1.x（当前 ${saxDirect ?? '缺失'}）。` +
    `为什么必须直接声明：微信「云端安装依赖」可能忽略 overrides，仅按 dependencies 安装；` +
    `显式声明 sax:1.4.1 后，xml2js 声明的 sax@>=0.6.0 会复用它，不会解析到 2.0.0`
  )
  console.log(`  FAIL dependencies.sax=${saxDirect ?? '缺失'}（应显式钉为 1.x）`)
} else {
  console.log(`  OK   dependencies.sax=${saxDirect}`)
}

// ---- 检查 3：模拟云端加载入口 ----
console.log('\n=== 模拟云端加载云函数入口 ===')
const nodeModules = path.join(ADMIN, 'node_modules')
if (!fs.existsSync(nodeModules)) {
  problems.push('cloudfunctions/admin/node_modules 不存在：请先在 cloudfunctions/admin 下执行 npm install，再在开发者工具中「上传并部署」并勾选云端安装依赖')
  console.log('  FAIL node_modules 不存在')
} else {
  const require = createRequire(import.meta.url)
  for (const name of Object.keys(deps)) {
    try {
      require.resolve(name, { paths: [ADMIN] })
      console.log(`  OK   ${name} 可解析`)
    } catch (error) {
      problems.push(`依赖 ${name} 无法解析（${error.code}）：请在 cloudfunctions/admin 下重新执行 npm install`)
      console.log(`  FAIL ${name} ${error.code}`)
    }
  }

  // 记录真实加载链：只有真正被 require 的包才会影响云端启动
  const loaded = new Set()
  const originalCompile = require.extensions['.js']
  require.extensions['.js'] = function (module, filename) {
    loaded.add(filename)
    return originalCompile(module, filename)
  }
  try {
    const mod = require(path.join(ADMIN, 'index.js'))
    if (typeof mod.main === 'function') {
      console.log('  OK   index.js 可加载，exports.main 为函数')
    } else {
      problems.push('index.js 未导出 main 函数')
      console.log('  FAIL index.js 未导出 main')
    }
  } catch (error) {
    problems.push(`index.js 加载失败：${error.message.split('\n')[0]}`)
    console.log(`  FAIL index.js 加载失败：${error.message.split('\n')[0]}`)
  }

  // ---- 检查 4：加载链上的包必须与云端 Node 运行时兼容 ----
  console.log(`\n=== 加载链运行时兼容性（微信云函数 Node ${SUPPORTED_NODE_MAJORS.join('/')}）===`)
  const NM = path.join(ADMIN, 'node_modules')
  const seen = new Set()
  let incompatible = 0
  for (const file of loaded) {
    // 只检查 node_modules 内的第三方包
    if (!file.startsWith(NM)) continue
    const rel = path.relative(NM, file)
    const pkgDir = path.join(NM, rel.split(path.sep)[0])
    const name = rel.split(path.sep)[0]
    if (seen.has(name)) continue
    seen.add(name)

    const pkgFile = path.join(pkgDir, 'package.json')
    if (!fs.existsSync(pkgFile)) continue
    let depPkg
    try {
      depPkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'))
    } catch {
      continue
    }

    // 4a. engines.node 要求高于云端运行时
    const minMajor = parseMinNodeMajor(depPkg.engines && depPkg.engines.node)
    let failed = false
    if (minMajor !== null && minMajor > MAX_NODE_MAJOR) {
      failed = true
      problems.push(
        `加载链上的 ${name}@${depPkg.version} 要求 Node ${depPkg.engines.node}，` +
        `微信云函数运行时为 Node ${SUPPORTED_NODE_MAJORS.join('/')}；` +
        `请在 package.json 用 overrides 钉到兼容版本`
      )
      console.log(`  FAIL ${name}@${depPkg.version} engines=${JSON.stringify(depPkg.engines)}`)
    }

    // 4b. 入口源码含旧运行时不支持的新语法
    // 不在此处 continue：engines 与语法两个信号都要报出来，排查时信息更全。
    const mainField = depPkg.main || 'index.js'
    const entry = path.join(pkgDir, mainField)
    if (fs.existsSync(entry)) {
      const modern = detectModernSyntax(entry)
      if (modern.length) {
        failed = true
        problems.push(
          `加载链上的 ${name}@${depPkg.version} 使用了 Node ${MAX_NODE_MAJOR}+ 才支持的语法` +
          `（${modern.join('、')}），在微信云函数运行时上 require 即抛 SyntaxError，进程异常退出；` +
          `请在 package.json 用 overrides 钉到兼容版本`
        )
        console.log(`  FAIL ${name}@${depPkg.version} 新语法: ${modern.join('、')}`)
      }
    }

    if (failed) {
      incompatible += 1
    } else {
      console.log(`  OK   ${name}@${depPkg.version}`)
    }
  }
  console.log(`  加载链第三方包 ${seen.size} 个，不兼容 ${incompatible} 个`)
}

// ---- 输出 ----
console.log('')
if (warnings.length) {
  for (const item of warnings) console.warn(`WARN  ${item}`)
}
if (problems.length) {
  for (const item of problems) console.error(`FAIL  ${item}`)
  console.error(`\n云函数部署前置检查未通过（${problems.length} 项）。`)
  console.error('修复后需在微信开发者工具中右键 cloudfunctions/admin →「上传并部署」到 tech-buddy 云环境。')
  process.exit(1)
}
console.log('云函数部署前置检查通过。')
