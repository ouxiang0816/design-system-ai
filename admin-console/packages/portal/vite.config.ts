import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { handlePixsoLibrary } from '../../scripts/mock-pixso-library.mjs'

// 设计系统页（monorepo 里的 packages/portal）：入口 index.html，构建产物 dist/index.html，部署在 /designAssets/designSystem/，Octo 里以 iframe 嵌入。
// 接口：后台 ds-server 的 /design-system-server/api/、/design-system-server/ws/（src/api.ts）。
// 本机开发：/design-system-server 代理到本机的 ds-server（DS_SERVER_URL，默认 http://127.0.0.1:4390）。

const mockSignIn: Plugin = {
  name: 'mock-signin',
  configureServer(server) {
    server.middlewares.use('/signIn/index.html', (_req, res) => {
      res.setHeader('content-type', 'text/html; charset=utf-8')
      res.end(readFileSync(new URL('../../scripts/mock-signin.html', import.meta.url)))
    })
    // Pixso 组件库明细接口和缩略图的替身（组件库接入方案；正式环境由统一网关提供）
    server.middlewares.use((req, res, next) => { if (!handlePixsoLibrary(req, res)) next() })
  },
}
const target = process.env.DS_SERVER_URL ?? 'http://127.0.0.1:4390'

export default defineConfig(({ command }) => ({
  base: process.env.VITE_BASE ?? (command === 'build' ? '/designAssets/designSystem/' : '/'),
  plugins: [react(), tailwindcss(), mockSignIn],
  server: {
    host: '127.0.0.1',
    port: 5183,
    strictPort: true,
    proxy: { '/design-system-server': { target, changeOrigin: true } },
  },
  preview: { host: '127.0.0.1', proxy: { '/design-system-server': { target, changeOrigin: true } } },
}))
