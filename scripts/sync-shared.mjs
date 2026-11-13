/**
 * sync-shared.mjs —— 跨端共享解析核心同步编译。
 *
 * 把单一源码 shared/src/index.ts 编译为 Node 可消费的 JS，供 scripts/（ESM）与
 * 测试 / 云函数（CJS）引用，确保三端源码唯一、哈希统一（cyrb53）。
 *
 * 生成物位于 scripts/_gen/，已被 .gitignore 忽略，属构建产物而非源码。
 * 任何改动 shared/ 后，运行本脚本（或 npm run build:shared）即可刷新 _gen。
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(__dirname, '..')
const entry = resolve(repoRoot, 'shared/src/index.ts')
const outEsm = resolve(__dirname, '_gen/shared.mjs')
const outCjs = resolve(__dirname, '_gen/shared.cjs')

/**
 * 把 shared 编译为指定模块格式。
 * @param format - 'esm' 供 scripts/ 与 ESM 测试；'cjs' 供 parse-handler 测试与云函数 require。
 * @param outfile - 输出绝对路径。
 */
async function compile(format, outfile) {
  await build({
    entryPoints: [entry],
    bundle: true,
    format,
    platform: 'node',
    target: 'node18',
    outfile,
    logLevel: 'warning'
  })
  console.log(`[sync-shared] ${format} -> ${outfile}`)
}

await compile('esm', outEsm)
await compile('cjs', outCjs)
