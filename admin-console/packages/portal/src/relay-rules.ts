// 门户代发规则（relay.ts 用；纯函数，没有浏览器依赖，ds-server/test/relay-rules.test.ts 直接测）。
// 网站（iframe）请门户代发的请求只放行两类，且只发本域（门户域名）下的路径，不能借门户请求别的域名：
//   · 内置：组件明细 /main/rest.root/workspace/pixsoFile/library、缩略图 /api/static/…（只读 GET）
//   · 部署配置追加的前缀（后台 DS_RELAY_ALLOW_PATHS，门户经 /design-system-server/api/relay-config 读）：GET / POST
// 登录信息只在门户：代发时门户自己加 uiplusToken 请求头和 cookie；网站传来的 Cookie、uiplusToken 等请求头一律丢掉。

export const BUILTIN_PATHS = [/^\/main\/rest\.root\/workspace\/pixsoFile\/library(\?|$)/, /^\/api\/static\//]
const CONFIG_METHODS = ["GET", "POST"]
/** 网站不能自己带的请求头（登录信息由门户加；其余是浏览器管的） */
const BLOCKED_HEADERS = new Set(["cookie", "cookie2", "uiplustoken", "authorization", "host", "origin", "referer", "content-length", "connection", "keep-alive", "transfer-encoding", "te", "upgrade", "proxy-authorization"])
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

export type RelayCheck = { ok: true; url: string; method: string } | { ok: false; error: string }

/** 配置的前缀是否合格：本域路径，/ 开头，不含 //、.、..、查询串、空白；不能只写 /（等于全放开） */
export const validPrefix = (p: string) =>
  p.length > 1 && /^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/.test(p) && !p.includes("//") && !/(^|\/)\.{1,2}(\/|$)/.test(p)

/** 检查网站要代发的地址和方法；origin = 门户自己的 origin，allow = 配置的前缀 */
export function checkRelay(raw: string, origin: string, allow: string[], method = "GET"): RelayCheck {
  const m = String(method || "GET").toUpperCase()
  const s = String(raw ?? "")
  let u: URL
  try {
    if (s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\")) u = new URL(s, origin)
    else if (/^https?:\/\//i.test(s)) u = new URL(s)
    else return { ok: false, error: "不允许的地址：只能是门户域名下的路径" }
  } catch {
    return { ok: false, error: "地址格式不对" }
  }
  if (u.origin !== origin) return { ok: false, error: `不允许的地址：只能请求门户域名（${origin}），不能请求 ${u.origin}` }
  if (u.username || u.password) return { ok: false, error: "地址里不能带用户名密码" }
  const path = u.pathname + u.search
  if (BUILTIN_PATHS.some((re) => re.test(path))) {
    if (m !== "GET") return { ok: false, error: `这个地址只能 GET：${u.pathname}` }
    return { ok: true, url: u.href, method: m }
  }
  if (allow.filter(validPrefix).some((p) => u.pathname.startsWith(p))) {
    if (!CONFIG_METHODS.includes(m)) return { ok: false, error: `不支持的请求方法：${m}` }
    return { ok: true, url: u.href, method: m }
  }
  return { ok: false, error: `不允许的地址：${u.pathname}（没有配置在 DS_RELAY_ALLOW_PATHS 里）` }
}

/** 网站带来的请求头：只留普通的，登录相关和浏览器管的丢掉 */
export function cleanHeaders(h: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  const pairs: [string, unknown][] = Array.isArray(h) ? (h as [string, unknown][]) : h && typeof h === "object" ? Object.entries(h as Record<string, unknown>) : []
  for (const [k, v] of pairs) {
    const name = String(k ?? "").trim()
    if (!HEADER_NAME.test(name) || BLOCKED_HEADERS.has(name.toLowerCase()) || /^(sec-|proxy-)/i.test(name)) continue
    const value = String(v ?? "")
    if (/[\r\n]/.test(value)) continue
    out[name] = value
  }
  return out
}
