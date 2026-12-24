// 联调用：不装 nginx 时，在本机托管两个网页（管理台 packages/admin/dist 在 /designAssets/designSystemAdmin/，设计系统页 packages/portal/dist 在 /designAssets/designSystem/，入口都是 index.html），
// 并把 /design-system-server/ 转发到后端 ds-server（后端接口都在这个前缀下；管理台和设计系统页共用这一个后端）。
// 和 deploy/nginx/default.conf.template 做的事一样；正式部署用 nginx。
// 另外提供假登录页 /signIn/index.html（scripts/mock-signin.html，统一登录门户的替身）：填工号、姓名写 localStorage.userInfo 后跳回。
// 正式部署不配这个路由，走真门户（同域的 /signIn/index.html）。
// 还有假人员搜索接口 /main/rest.root/workspace/user/getW3UserByAccounts?keyword=（scripts/mock-user-search.mjs，数据 scripts/mock-people.json），
// 假 Pixso 组件库明细 /main/rest.root/workspace/pixsoFile/library 和缩略图 /api/static/…（scripts/mock-pixso-library.mjs）。
//   node scripts/serve-dist.mjs            环境变量：DS_SERVER_URL（默认 http://127.0.0.1:4390）、PORT（默认 5182）
import { createReadStream, existsSync, statSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { handleUserSearch } from './mock-user-search.mjs'
import { handlePixsoLibrary } from './mock-pixso-library.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const sites = [
  { base: '/designAssets/designSystemAdmin/', dir: path.resolve(here, '..', 'packages', 'admin', 'dist'), index: 'index.html', build: 'npm run build:admin' },
  { base: '/designAssets/designSystem/', dir: path.resolve(here, '..', 'packages', 'portal', 'dist'), index: 'index.html', build: 'npm run build:portal' },
]
const upstream = new URL(process.env.DS_SERVER_URL ?? process.env.DS_ADMIN_SERVER_URL ?? 'http://127.0.0.1:4390')
const port = Number(process.env.PORT ?? 5182)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json; charset=utf-8' }
for (const s of sites) if (!existsSync(path.join(s.dir, s.index))) console.warn(`还没有 ${s.dir}/${s.index}：先 ${s.build}`)

http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (url.pathname.startsWith('/design-system-server/')) {
    const up = http.request({ hostname: upstream.hostname, port: upstream.port, method: req.method, path: req.url, headers: { ...req.headers, host: upstream.host } }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers)
      r.pipe(res)
    })
    up.on('error', (e) => { res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }); res.end(`连不上后端 ${upstream.href}：${e.message}`) })
    return req.pipe(up)
  }
  if (url.pathname === '/signIn/index.html') {
    res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' })
    return createReadStream(path.join(here, 'mock-signin.html')).pipe(res)
  }
  // 人员搜索接口的替身（管理台 userSearch.ts 调的同域路径）
  if (url.pathname === '/main/rest.root/workspace/user/getW3UserByAccounts') return handleUserSearch(req, res)
  // Pixso 组件库明细接口和缩略图的替身（组件库接入方案；正式环境由统一网关提供）
  if (handlePixsoLibrary(req, res)) return
  if (url.pathname === '/' || url.pathname === '/designAssets/designSystem') { res.writeHead(302, { location: '/designAssets/designSystem/' + url.search }); return res.end() }
  if (url.pathname === '/designAssets/designSystemAdmin') { res.writeHead(302, { location: '/designAssets/designSystemAdmin/' + url.search }); return res.end() }
  const site = sites.find((s) => url.pathname.startsWith(s.base))
  if (!site) { res.writeHead(404); return res.end() }
  const rel = decodeURIComponent(url.pathname.slice(site.base.length))
  let file = path.resolve(site.dir, rel)
  if (!file.startsWith(site.dir + path.sep) || !existsSync(file) || statSync(file).isDirectory()) file = path.join(site.dir, site.index)
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': file.endsWith(site.index) ? 'no-store' : 'public, max-age=3600' })
  createReadStream(file).pipe(res)
}).listen(port, '127.0.0.1', () => console.log(`设计系统页：http://127.0.0.1:${port}/designAssets/designSystem/  管理台：http://127.0.0.1:${port}/designAssets/designSystemAdmin/  接口转发到 ${upstream.href}`))
