// 设计系统网站（iframe）请求统一网关的中继（组件库接入方案）。
// 网站编辑组件时「从组件库选择」要读 Pixso 组件库明细和缩略图，这两个接口在统一网关上，要带门户会话的 uiplusToken 头和 cookie。
// 网站在 Agent 编辑会话里跑在本机 127.0.0.1 上，和网关不同域，拿不到这些登录信息，所以由本页（门户域名下）代为请求：
//   网站 → { type: "dsm:relay-fetch", id, url, as }   url 是网关上的路径（/main/… 或 /api/static/…），as = "text" | "dataurl"
//   本页 → { type: "dsm:relay-fetch-result", id, data | error, origin, host }   origin / host 是本页的域名（网站拼缩略图地址、查 Pixso 域名用）
// 只放行下面两类地址，网站不能借本页请求别的接口。
// 凭证：在 Octo 里用宿主握手时给的 uiplusToken（请求头）和 uiplusCookie（写进本页域名的 cookie），见 host.ts；
// 浏览器直接打开时用门户的 localStorage.uiplusToken 和浏览器自己的 cookie。
// 注意：统一登录 v1.0 约定前端不读 uiplusToken，这里是唯一的例外（网关接口要求这个请求头）。
import { gatewayToken } from "./host"
const ALLOWED = [/^\/main\/rest\.root\/workspace\/pixsoFile\/library(\?|$)/, /^\/api\/static\//]

type RelayRequest = { type?: string; id?: string; url?: string; as?: string }


const toDataUrl = (blob: Blob) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result))
  r.onerror = () => no(new Error("读取图片失败"))
  r.readAsDataURL(blob)
})

/** 处理 frame() 这个 iframe 发来的中继请求；返回取消函数 */
export function installRelay(frame: () => HTMLIFrameElement | null | undefined) {
  const onMessage = async (event: MessageEvent) => {
    const data = event.data as RelayRequest
    if (data?.type !== "dsm:relay-fetch" || typeof data.id !== "string") return
    const win = frame()?.contentWindow
    if (!win || event.source !== win) return
    const reply = (body: { data?: string; error?: string }) =>
      win.postMessage({ type: "dsm:relay-fetch-result", id: data.id, origin: location.origin, host: location.host, ...body }, event.origin === "null" ? "*" : event.origin)
    const path = String(data.url ?? "")
    if (!path.startsWith("/") || path.startsWith("//") || !ALLOWED.some((re) => re.test(path))) return reply({ error: "不允许的地址" })
    try {
      const token = gatewayToken()
      const res = await fetch(new URL(path, location.origin), { credentials: "include", cache: "no-store", headers: token ? { uiplusToken: token } : {} })
      if (!res.ok) return reply({ error: `请求失败（${res.status}）` })
      reply({ data: data.as === "dataurl" ? await toDataUrl(await res.blob()) : await res.text() })
    } catch (e) {
      reply({ error: e instanceof Error ? e.message : String(e) })
    }
  }
  window.addEventListener("message", onMessage)
  return () => window.removeEventListener("message", onMessage)
}
