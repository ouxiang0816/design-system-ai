import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

// 本机开发时的假登录页（统一登录门户 /signIn/index.html 的替身，见 scripts/mock-signin.html）；构建产物里没有它
const mockSignIn: Plugin = {
  name: 'mock-signin',
  configureServer(server) {
    server.middlewares.use('/signIn/index.html', (_req, res) => {
      res.setHeader('content-type', 'text/html; charset=utf-8')
      res.end(readFileSync(new URL('./scripts/mock-signin.html', import.meta.url)))
    })
  },
}

// /api 代理到 admin 角色的工具包服务（scripts/dev.mjs 启动并传入地址和令牌）。
// 令牌只在代理里加，浏览器拿不到；图片和预览 iframe 也走同一个代理。
const target = process.env.DS_SERVICE_URL ?? 'http://127.0.0.1:4381'
const token = process.env.DS_TOKEN ?? ''

// 两个独立网页共用这个工程（12-09 解耦方案 v3）：
//   管理台      index.html   部署在 /admin/（npm run build:server）
//   设计系统页  portal.html  部署在 /ds/（npm run build:portal），Octo 里以 iframe 嵌入
// 两者调同一个后端 ds-server：管理台走 /admin-api/，设计系统页走 /api/ 和 /ws/。
const entry = process.env.VITE_ENTRY === 'portal' ? 'portal.html' : 'index.html'

export default defineConfig({
  // 部署到后台服务时管理台挂在 /admin/、设计系统页挂在 /ds/ 下
  base: process.env.VITE_BASE ?? '/',
  plugins: [react(), tailwindcss(), mockSignIn],
  build: { rollupOptions: { input: entry } },
  server: {
    host: '127.0.0.1',
    port: 5181,
    // 端口被占用时直接报错，不悄悄换端口（旧进程还占着 5181 时打开的会是没有工具包服务的旧页面，接口全是 502）
    strictPort: true,
    proxy: {
      '/api': { target, changeOrigin: true, headers: { 'x-ds-token': token } },
    },
  },
  preview: {
    host: '127.0.0.1',
    proxy: {
      '/api': { target, changeOrigin: true, headers: { 'x-ds-token': token } },
    },
  },
})
