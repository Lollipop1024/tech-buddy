'use strict'
/**
 * 本机 Web 控制台开发监督进程。
 * - Vite 提供前端 HMR，监听 8787
 * - node --watch 提供 API 自动重启，监听 8788
 * 浏览器始终访问 8787，/api 由 Vite 代理到 8788。
 */
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../..')
const WEB_PORT = Number(process.env.CONSOLE_WEB_PORT || 8787)
const API_PORT = Number(process.env.CONSOLE_API_PORT || 8788)
const VITE_BIN = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
const VITE_CONFIG = path.join(__dirname, 'vite.config.ts')
const SERVER = path.join(__dirname, 'server.mjs')

const env = {
  ...process.env,
  CONSOLE_WEB_PORT: String(WEB_PORT),
  CONSOLE_API_PORT: String(API_PORT),
  CONSOLE_PORT: String(API_PORT)
}

const children = [
  spawn(process.execPath, [VITE_BIN, '--config', VITE_CONFIG], { cwd: ROOT, env, stdio: 'inherit' }),
  spawn(process.execPath, ['--watch', SERVER], { cwd: ROOT, env, stdio: 'inherit' })
]

let stopping = false
function shutdown(code = 0) {
  if (stopping) return
  stopping = true
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM')
  }
  setTimeout(() => {
    for (const child of children) {
      if (!child.killed) child.kill('SIGKILL')
    }
  }, 3000).unref()
  process.exit(code)
}

for (const child of children) {
  child.on('exit', (code) => {
    if (!stopping) shutdown(code ?? 1)
  })
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

console.log(`Tech Buddy console dev: http://127.0.0.1:${WEB_PORT} (API ${API_PORT})`)
