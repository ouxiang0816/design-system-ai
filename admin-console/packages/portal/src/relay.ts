// 设计系统网站（iframe）请门户代发请求（组件库接入方案）。
// 网站编辑组件时「从组件库选择」要读组件库列表（fetch-subscribe.js 用 ctx.fetch 发的请求）、Pixso 组件库明细和缩略图，
// 这些接口在统一网关上，要带门户会话的 uiplusToken 头和 cookie。网站在 Agent 编辑会话里跑在本机 127.0.0.1 上，
// 和网关不同域，拿不到这些登录信息，所以由本页（门户域名下）代为请求；登录信息只留在本页，不交给网站。
//   网站 → { type: "dsm:hello", id }                                    问门户域名
//   本页 → { type: "dsm:hello-result", id, origin, host }
//   网站 → { type: "dsm:relay-fetch", id, url, as, init? }   url 是门户域名下的路径或完整地址；
//          as = "text" | "dataurl"（只要内容，非 2xx 算失败）| "response"（ctx.fetch 用：带状态码、响应头，非 2xx 也照样返回）；
//          init = { method, headers, body }（body 只收字符串）
//   本页 → { type: "dsm:relay-fetch-result", id, data | error, origin, host, status?, statusText?, headers? }
// 放行哪些地址见 relay-rules.ts：内置组件明细、缩略图 + 后台配置的 DS_RELAY_ALLOW_PATHS 前缀（经 /design-system-server/api/relay-config 读）。
// 凭证：在 Octo 里用宿主握手时给的 uiplusToken（请求头）和 uiplusCookie（写进本页域名的 cookie），见 host.ts；
// 浏览器直接打开时用门户的 localStorage.uiplusToken 和浏览器自己的 cookie。
// 注意：统一登录 v1.0 约定前端不读 uiplusToken，这里是唯一的例外（网关接口要求这个请求头）。
import { gatewayToken } from "./host"
import { checkRelay, cleanHeaders } from "./relay-rules"

const API = import.meta.env.VITE_DS_SERVER ?? "/design-system-server"
type RelayRequest = { type?: string; id?: string; url?: string; as?: string; init?: { method?: string; headers?: unknown; body?: unknown } }

/** 后台配置的放行前缀：每次打开编辑页读一次；读不到就只放行内置的 */
let allowLoad: Promise<string[]> | null = null
const allowPaths = () => allowLoad ??= fetch(`${API}/api/relay-config`, { cache: "no-store", credentials: "same-origin" })
  .then((r) => (r.ok ? r.json() : {}))
  .then((j: { allowPaths?: unknown }) => (Array.isArray(j.allowPaths) ? j.allowPaths.map(String) : []))
  .catch(() => { allowLoad = null; return [] as string[] })

const toDataUrl = (blob: Blob) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result))
  r.onerror = () => no(new Error("读取图片失败"))
  r.readAsDataURL(blob)
})

/** 处理 frame() 这个 iframe 发来的代发请求；返回取消函数 */
export function installRelay(frame: () => HTMLIFrameElement | null | undefined) {
  const onMessage = async (event: MessageEvent) => {
    const data = event.data as RelayRequest
    if ((data?.type !== "dsm:relay-fetch" && data?.type !== "dsm:hello") || typeof data.id !== "string") return
    const win = frame()?.contentWindow
    if (!win || event.source !== win) return
    const target = event.origin === "null" ? "*" : event.origin
    if (data.type === "dsm:hello") {
      win.postMessage({ type: "dsm:hello-result", id: data.id, origin: location.origin, host: location.host }, target)
      return
    }
    const reply = (body: Record<string, unknown>) =>
      win.postMessage({ type: "dsm:relay-fetch-result", id: data.id, origin: location.origin, host: location.host, ...body }, target)
    const init = data.init && typeof data.init === "object" ? data.init : {}
    const check = checkRelay(String(data.url ?? ""), location.origin, await allowPaths(), init.method)
    if (!check.ok) return reply({ error: check.error })
    if (init.body != null && typeof init.body !== "string") return reply({ error: "请求体只支持字符串（对象请先 JSON.stringify）" })
    try {
      const token = gatewayToken()
      const res = await fetch(check.url, {
        method: check.method,
        credentials: "include",
        cache: "no-store",
        headers: { ...cleanHeaders(init.headers), ...(token ? { uiplusToken: token } : {}) },
        body: check.method === "GET" ? undefined : (init.body as string | undefined),
      })
      if (data.as === "response") {
        return reply({ status: res.status, statusText: res.statusText, headers: [...res.headers.entries()], data: await res.text() })
      }
      if (!res.ok) return reply({ error: `请求失败（${res.status}）` })
      reply({ data: data.as === "dataurl" ? await toDataUrl(await res.blob()) : await res.text() })
    } catch (e) {
      reply({ error: e instanceof Error ? e.message : String(e) })
    }
  }
  window.addEventListener("message", onMessage)
  return () => window.removeEventListener("message", onMessage)
}
