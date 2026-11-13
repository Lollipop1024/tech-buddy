import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

// 纯前端管理台：浏览器直接运行，无后端。LLM 调用经浏览器 fetch（需端点支持 CORS）。
// 开发期通过 Vite 同源代理 /llm-proxy 转发到用户配置的 baseURL，规避端点 CORS 限制；
// 真实目标由 client 注入的 x-llm-base 头在请求时动态决定（支持任意端点）。
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) }
  },
  server: {
    port: 5180,
    host: true,
    proxy: {
      '/llm-proxy': {
        // 开发期统一转发到本地运行的 LLM 服务；可用 LLM_PROXY_TARGET 环境变量覆盖（如 http://127.0.0.1:11434/v1）。
        // 不再由前端动态传 baseURL，避免自定义头/路径段被代理层丢弃导致转发失败。
        target: process.env.LLM_PROXY_TARGET || 'http://127.0.0.1:3425/v1',
        changeOrigin: true,
        // 兼容两种前端格式：/llm-proxy/chat/completions 与 /llm-proxy/<编码>/chat/completions。
        // 必须锚定 /chat/completions 保留该段，否则 /chat 会被误当“可选编码段”删掉变成 /completions。
        rewrite: (p) => p.replace(/^\/llm-proxy(?:\/[^/]+)?(\/chat\/completions)$/, '$1'),
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            console.log('[llm-proxy] forwarding ->', (proxyReq as any).getHeader('host'), (proxyReq as any).path)
          })
          // 上游连接失败时返回可读 JSON（而非裸 500），便于定位
          proxy.on('error', (err, _req, res) => {
            const code = (err as NodeJS.ErrnoException).code || err.message
            console.log('[llm-proxy] error', code, err.message)
            if (res && typeof (res as any).writeHead === 'function') {
              ;(res as any).writeHead(502, { 'Content-Type': 'application/json' })
              ;(res as any).end(
                JSON.stringify({
                  error: 'proxy_error',
                  code,
                  message: err.message,
                  hint: '上游连接失败：请确认 LLM 服务（LLM_PROXY_TARGET 指向的地址）正在运行且地址正确。'
                })
              )
            }
          })
        }
      }
    }
  },
  build: { outDir: 'dist', sourcemap: false },
  css: { preprocessorOptions: { scss: { api: 'modern' } } }
})
