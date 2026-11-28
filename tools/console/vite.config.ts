import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const webPort = Number(process.env.CONSOLE_WEB_PORT || 8787)
const apiPort = Number(process.env.CONSOLE_API_PORT || 8788)

export default defineConfig({
  root: __dirname,
  appType: 'spa',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: webPort,
    strictPort: true,
    proxy: {
      '/api': `http://127.0.0.1:${apiPort}`
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
})
