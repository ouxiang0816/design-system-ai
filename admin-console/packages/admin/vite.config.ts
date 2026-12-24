import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { handleUserSearch } from '../../scripts/mock-user-search.mjs'

// 管理台（monorepo 里的 packages/admin）：入口 index.html，构建产物 dist/index.html，部署在 /designAssets/designSystemAdmin/。
// 接口：后台 ds-server 的 /design-system-server/admin-api/（src/api/client.ts）。

// 本机开发时的假登录页和假人员搜索接口（统一登录门户 /signIn/index.html 的替身，见仓库的 scripts/mock-signin.html）；构建产物里没有它
const mockSignIn: Plugin = {
  name: 'mock-signin',
  configureServer(server) {
    server.middlewares.use('/signIn/index.html', (_req, res) => {
      res.setHeader('content-type', 'text/html; charset=utf-8')
      res.end(readFileSync(new URL('../../scripts/mock-signin.html', import.meta.url)))
    })
    // 人员搜索接口的替身（新增人员的搜索下拉调它，见 src/utils/userSearch.ts）
    server.middlewares.use('/main/rest.root/workspace/user/getW3UserByAccounts', (req, res) => handleUserSearch(req, res))
  },
}

// 本机开发：/api 代理到 admin 角色的工具包服务（scripts/dev.mjs 启动并传入地址和令牌）。
// 令牌只在代理里加，浏览器拿不到；图片和预览 iframe 也走同一个代理。
const target = process.env.DS_SERVICE_URL ?? 'http://127.0.0.1:4381'
const token = process.env.DS_TOKEN ?? ''

export default defineConfig(({ command }) => ({
  // 构建时挂在 /designAssets/designSystemAdmin/ 下（VITE_BASE 可改）；开发时在根路径
  base: process.env.VITE_BASE ?? (command === 'build' ? '/designAssets/designSystemAdmin/' : '/'),
  plugins: [react(), tailwindcss(), mockSignIn],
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
}))
