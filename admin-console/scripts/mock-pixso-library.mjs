// 本地联调：Pixso 组件库明细接口和缩略图的替身（组件库接入方案 1.2）。正式环境这两个地址由统一网关提供。
//   GET /main/rest.root/workspace/pixsoFile/library?fileKey=…   要求带 uiplusToken 请求头（门户中继会带上）；
//       响应是双重编码：{ content: "<组件明细 JSON 字符串>" }，数据在 mock-pixso-library.json
//   GET /api/static/design-systems/pixso-thumbs/<guid>.png        返回一张写着组件名的示意图（SVG，找不到组件时写 guid）
//   GET|POST /main/mock/subscribed-libraries                       演示「内网组件库列表接口」（ctx.fetch 联调用），返回演示库树 + 回显
import { readFileSync } from 'node:fs'

const data = JSON.parse(readFileSync(new URL('./mock-pixso-library.json', import.meta.url), 'utf8'))
const LIB = '/main/rest.root/workspace/pixsoFile/library'
const THUMB = '/api/static/design-systems/pixso-thumbs/'
const SUBSCRIBED = '/main/mock/subscribed-libraries'
const DEMO_SCRIPT = new URL('../../ds-server/resources/design-system-kit/site/fetch-subscribe.js', import.meta.url).href
/** 缩略图地址 → 示意图上写的字：组件集写「集名 · 变体名」，普通组件写组件名 */
const label = new Map(Object.values(data.libraries).flatMap((l) => Object.values(l.components).map((c) => {
  const set = c.containing_frame?.containingStateGroup
  return [String(c.thumbnail_url ?? '').split('/').pop()?.replace(/\.png$/, ''), set ? `${set.name} · ${c.name}` : c.name]
})))
const xml = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch])

/** 处理了返回 true；不是这两个地址返回 false */
export function handlePixsoLibrary(req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (url.pathname === LIB) {
    if (!req.headers.uiplustoken) {
      res.writeHead(401, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: '缺少 uiplusToken 请求头（本地假登录页登录后会写入）' }))
      return true
    }
    const lib = data.libraries[url.searchParams.get('fileKey') ?? '']
    res.writeHead(lib ? 200 : 404, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(lib ? { content: JSON.stringify(lib) } : { error: '没有这个组件库' }))
    return true
  }
  if (url.pathname === SUBSCRIBED) {
    // 演示「内网组件库列表接口」：fetch-subscribe.js 用 ctx.fetch 请求它（要在 DS_RELAY_ALLOW_PATHS 里放行 /main/mock/）。
    // 返回演示库树，并回显收到的方法、请求体、有没有登录信息，方便核对代发
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', async () => {
      const ok = !!req.headers.uiplustoken
      const { fetchSubscribedLibraries } = await import(DEMO_SCRIPT)
      const r = ok ? await fetchSubscribedLibraries() : null
      res.writeHead(ok ? 200 : 401, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-mock': 'subscribed-libraries' })
      res.end(JSON.stringify(ok ? { ...r, echo: { method: req.method, body: Buffer.concat(chunks).toString('utf8'), uiplusToken: req.headers.uiplustoken === 'fake-from-script' ? 'script' : 'portal', cookie: /(^|;\s*)fake=1/.test(req.headers.cookie ?? '') ? 'script' : 'portal', contentType: req.headers['content-type'] ?? '' } } : { error: '缺少 uiplusToken 请求头' }))
    })
    return true
  }
  if (url.pathname.startsWith(THUMB)) {
    const guid = decodeURIComponent(url.pathname.slice(THUMB.length)).replace(/\.png$/, '').replace(/[^\w:-]/g, '')
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' })
    res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120" viewBox="0 0 240 120"><rect x="1" y="1" width="238" height="118" rx="10" fill="#eaf1ff" stroke="#9bbcff"/><text x="120" y="66" font-family="sans-serif" font-size="16" text-anchor="middle" fill="#0a59f7">${xml(label.get(guid.replace(/:/g, '-')) ?? guid)}</text></svg>`)
    return true
  }
  return false
}
