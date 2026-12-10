import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

// 设计系统页（monorepo 里的 packages/portal）：入口 index.html，构建产物 dist/index.html，部署在 /ds/，Octo 里以 iframe 嵌入。
// 接口：后台 ds-server 的 /design-system-server/api/、/design-system-server/ws/（src/api.ts）。
// 本机开发：/design-system-server 代理到本机的 ds-server（DS_SERVER_URL，默认 http://127.0.0.1:4390）。

const mockSignIn: Plugin = {
  name: 'mock-signin',
  configureServer(server) {
    server.middlewares.use('/signIn/index.html', (_req, res) => {
      res.setHeader('content-type', 'text/html; charset=utf-8')
      res.end(readFileSync(new URL('../../scripts/mock-signin.html', import.meta.url)))
    })
  },
}
const target = process.env.DS_SERVER_URL ?? 'http://127.0.0.1:4390'

export default defineConfig(({ command }) => ({
  base: process.env.VITE_BASE ?? (command === 'build' ? '/ds/' : '/'),
  plugins: [react(), tailwindcss(), mockSignIn],
  server: {
    host: '127.0.0.1',
    port: 5183,
    strictPort: true,
    proxy: { '/design-system-server': { target, changeOrigin: true } },
  },
  preview: { host: '127.0.0.1', proxy: { '/design-system-server': { target, changeOrigin: true } } },
}))
