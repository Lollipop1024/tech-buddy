/**
 * 测试辅助：把 TypeScript 源码用 esbuild 编译为临时 CJS 并加载。
 *
 * 为什么需要：项目测试运行器为 node:test + .mjs，而源码是 TS；
 * 现场编译可在不引入新测试框架、不复制业务逻辑的前提下验证「同一份源码」（单一事实源）。
 *
 * 为什么替换 @tarojs/taro：@tarojs/runtime 依赖编译期宏 ENABLE_INNER_HTML，
 * 纯 Node 环境 require 会抛 ReferenceError；用内存 Map 提供存储 API 即可覆盖访问层。
 * 该 stub 不改动任何产品源码。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

/** 项目根目录（本文件位于 scripts/test-helpers/） */
export const ROOT = path.resolve(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), '../..')

/**
 * 创建 Taro 存储 stub 文件。
 * @returns stub 绝对路径
 */
function createTaroStub() {
  const file = path.join(os.tmpdir(), `tech-buddy-taro-stub-${process.pid}.cjs`)
  fs.writeFileSync(
    file,
    `const store = new Map();\n` +
      `module.exports = {\n` +
      `  getStorageSync: (k) => (store.has(k) ? store.get(k) : ''),\n` +
      `  setStorageSync: (k, v) => store.set(k, v),\n` +
      `  cloud: undefined\n` +
      `};\n`
  )
  return file
}

const TARO_STUB = createTaroStub()

/**
 * 编译虚拟入口并加载模块。
 * @param {string} entries - TS 源码，import 路径相对 ROOT 解析
 * @returns {Record<string, unknown>} require 后的模块对象
 */
export function loadTs(entries) {
  const esbuild = require('esbuild')
  const outfile = path.join(
    os.tmpdir(),
    `tech-buddy-test-${process.pid}-${Math.random().toString(36).slice(2)}.cjs`
  )
  esbuild.buildSync({
    stdin: { contents: entries, resolveDir: ROOT, sourcefile: 'virtual-entry.ts', loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile,
    tsconfig: path.join(ROOT, 'tsconfig.json'),
    alias: { '@tarojs/taro': TARO_STUB },
    logLevel: 'silent'
  })
  try {
    return require(outfile)
  } finally {
    fs.rmSync(outfile, { force: true })
  }
}
