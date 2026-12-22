// 设计系统页 ↔ 宿主（Octo 客户端）的通用桥接消息。只在被 iframe 嵌入时发；浏览器直接打开时什么也不做。
// 统一登录门户改造后：鉴权不再经过这里（没有令牌）；保留的是「用 Agent 编辑」「本机草稿」「侧边打开链接」「结果页」这些宿主能力，
// 以及嵌入时把宿主的 userInfo 写进本页 localStorage（见 syncUserInfoFromHost）。
// 宿主侧按 type 处理，不含设计系统逻辑（Octo 只认「用某个 Agent 打开会话」「侧边打开链接」这类通用动作）。

import { getUserInfo, notifyUserInfoChanged, parseUserInfo, type UserInfo } from "@ds-web/shared/auth"

export const embedded = () => window.parent !== window

// ---------------------------------------------------------------- 身份（在 Octo 里嵌入时）
// 页面只从自己的 localStorage.userInfo 读身份（utils/auth.ts）。在 Octo 里嵌入时，本页和门户登录页不在同一个存储里，
// 读不到门户写的 userInfo：页面启动时发 {type:"onLoad"}，宿主回 {type:"userInfo", data}，这里校验后原样写进本页的
// localStorage.userInfo，之后仍统一按 auth.ts 读。浏览器直接打开时什么也不做（门户登录写的 userInfo 直接可读）。
const USER_KEY = "userInfo"
let hostListening = false

// ---------------------------------------------------------------- 网关凭证（在 Octo 里嵌入时，只给 relay.ts 用）
// 宿主握手时还会发 {type:"uiplusToken", data} 和 {type:"uiplusCookie", data}（cookie 字符串「a=1; b=2」，可能为空）。
// 本页在 Octo 里是跨站 iframe，门户登录时网关种的 cookie 不一定带得上，所以：
//   · token 只放内存，relay 请求网关时放进 uiplusToken 请求头；
//   · cookie 逐个写进本页域名（Path=/；https 下加 SameSite=None; Secure，跨站 iframe 里的请求才会带上），
//     relay 用 credentials:"include" 请求同域网关时由浏览器带上。宿主刷新登录后再发时覆盖成新值（HttpOnly 的同名 cookie 浏览器不让改，照旧用它）。
// 浏览器直接打开时宿主不发这两条，relay 照旧读门户的 localStorage.uiplusToken 和浏览器自己的 cookie。
let hostToken = ""
export const gatewayToken = () => {
  if (hostToken) return hostToken
  try { return localStorage.getItem("uiplusToken") ?? "" } catch { return "" }
}
const COOKIE_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/
function applyHostCookie(raw: string) {
  const secure = location.protocol === "https:" ? "; SameSite=None; Secure" : ""
  for (const part of raw.split(";")) {
    const i = part.indexOf("=")
    if (i <= 0) continue
    const name = part.slice(0, i).trim(), value = part.slice(i + 1).trim()
    if (!COOKIE_NAME.test(name) || /[;\r\n]/.test(value)) continue
    document.cookie = `${name}=${value}; Path=/${secure}`
  }
}
function takeHostCredential(type: string, data: unknown) {
  if (type === "uiplusToken") {
    const d = data as { token?: unknown; cookie?: unknown } | string
    if (typeof d === "string") hostToken = d
    else if (d && typeof d === "object") {
      if (typeof d.token === "string") hostToken = d.token
      if (typeof d.cookie === "string") applyHostCookie(d.cookie)
    }
  }
  if (type === "uiplusCookie" && typeof data === "string") applyHostCookie(data)
}
export function syncUserInfoFromHost() {
  if (!embedded() || hostListening) return
  hostListening = true
  window.addEventListener("message", (e: MessageEvent) => {
    if (e.source !== window.parent) return
    let d = e.data as { type?: unknown; data?: unknown } | string
    if (typeof d === "string") { try { d = JSON.parse(d) } catch { return } }
    if (!d || typeof d !== "object") return
    if (d.type === "uiplusToken" || d.type === "uiplusCookie") return takeHostCredential(d.type, d.data)
    if (d.type !== "userInfo") return
    const raw = typeof d.data === "string" ? d.data : JSON.stringify(d.data ?? null)
    if (!parseUserInfo(raw)) return
    if (localStorage.getItem(USER_KEY) === raw) return
    localStorage.setItem(USER_KEY, raw)
    notifyUserInfoChanged()
    window.dispatchEvent(new Event("storage-host"))
  })
  const hello = () => window.parent.postMessage({ type: "onLoad" }, "*")
  if (document.readyState === "complete") hello()
  else window.addEventListener("load", hello, { once: true })
}
/** 已有身份立即返回；在 Octo 里还没有时等宿主回发一会儿（深链、刷新直进时身份可能晚于页面逻辑），超时得 null */
export function waitUserInfo(timeoutMs = 800): Promise<UserInfo | null> {
  const now = getUserInfo()
  if (now || !embedded()) return Promise.resolve(now)
  return new Promise((done) => {
    const t = setTimeout(() => { window.removeEventListener("storage-host", on); done(getUserInfo()) }, timeoutMs)
    const on = () => { const u = getUserInfo(); if (u) { clearTimeout(t); window.removeEventListener("storage-host", on); done(u) } }
    window.addEventListener("storage-host", on)
  })
}

/**
 * 请宿主用指定 Agent 打开或找回一个会话：
 *   agent     配置里定义的 Agent 名（编辑会话用 octo_make）
 *   key       会话找回键：同一个 key 再次打开时回到原来的会话
 *   title     会话标题
 *   skill     打开会话时预先加载的 Skill（设计系统管理 Skill）
 *   metadata  宿主原样附在会话每条消息上的信息（脚本据此知道在改哪个设计系统）
 */
export type OpenAgentSession = {
  type: "octo:open-agent-session"
  agent: string
  key: string
  title: string
  skill?: string
  /** 进入会话时显示成用户第一条消息的文案（聊天里看得见），如「我想要编辑 XX 设计系统」 */
  message?: string
  /** 不显示的系统提示词：宿主作为隐藏消息和 message 一起发给模型 */
  prompt?: string
  /**
   * 进入会话时宿主在右侧打开的预览页。workspace：这个页面可以读写的本机工作区命名空间，
   * 宿主把它放在会话工作目录下（<会话目录>/<命名空间>-<键>/），页面经 octo:workspace 读写
   */
  preview?: { url: string; title: string; pinned?: boolean; workspace?: string }
  /** 会话里的规范下拉固定显示这个 Skill 并置灰 */
  lockedSkill?: string
  metadata?: Record<string, string>
  /** 删除这个会话时，宿主在确认框里加的提醒 */
  deleteNotice?: string
}
/** 请宿主在侧边打开一个链接（预览页等） */
export type OpenSideLink = { type: "octo:open-side-link"; url: string; title?: string }

export function postToHost(msg: OpenAgentSession | OpenSideLink) {
  if (!embedded()) return false
  window.parent.postMessage(msg, "*")
  return true
}

// ---------------------------------------------------------------- 本机工作区（宿主 Octo 提供；设计系统草稿放在这里）
// 请求 {type:"octo:workspace", reqId, op, key, files?, meta?}，宿主回 {type:"octo:workspace:result", reqId, ok, data?, error?}。
// 命名空间由宿主决定（设计系统页是 design-system），网页只给键（设计系统 id）。浏览器直接打开或宿主不支持时不可用。
export type WorkspaceSnapshot = { files: Record<string, string>; meta: unknown; hash: string }
export type WorkspaceStat = { hash: string; meta: unknown; files: number }
export type HostWorkspace = {
  read: (key: string) => Promise<WorkspaceSnapshot | null>
  stat: (key: string) => Promise<WorkspaceStat | null>
  /** assets：放在工作区目录里、files/ 以外的文件（如编辑页、本机引擎） */
  write: (key: string, files: Record<string, string>, meta?: unknown, assets?: Record<string, string>) => Promise<{ hash: string }>
  remove: (key: string) => Promise<unknown>
  /** 让宿主在本机运行工作区目录里的服务脚本（entry 相对工作区目录），返回它的地址 http://127.0.0.1:<端口> */
  serve: (key: string, entry: string, args: string[]) => Promise<{ url: string }>
}

let seq = 0
function request<T>(op: string, key: string, extra: Record<string, unknown> = {}, timeoutMs = 15000): Promise<T> {
  if (!embedded()) return Promise.reject(new Error("不在 Octo 里，不能读写本机草稿"))
  const reqId = `ws-${Date.now().toString(36)}-${++seq}`
  return new Promise<T>((done, fail) => {
    const timer = setTimeout(() => { window.removeEventListener("message", onMessage); fail(new Error("Octo 没有响应本机草稿请求")) }, timeoutMs)
    function onMessage(e: MessageEvent) {
      const d = e.data as { type?: string; reqId?: string; ok?: boolean; data?: unknown; error?: string }
      if (e.source !== window.parent || d?.type !== "octo:workspace:result" || d.reqId !== reqId) return
      clearTimeout(timer)
      window.removeEventListener("message", onMessage)
      if (d.ok) done(d.data as T)
      else fail(new Error(d.error || "本机草稿读写失败"))
    }
    window.addEventListener("message", onMessage)
    window.parent.postMessage({ type: "octo:workspace", reqId, op, key, ...extra }, "*")
  })
}

/** 宿主支持本机工作区时返回接口，否则 null（先试一次 stat，3 秒内没回应或明确不支持都算不支持） */
export async function hostWorkspace(probeKey: string): Promise<HostWorkspace | null> {
  if (!embedded()) return null
  try {
    await request("stat", probeKey, {}, 3000)
  } catch {
    return null
  }
  return {
    read: (key) => request("read", key),
    stat: (key) => request("stat", key),
    write: (key, files, meta, assets) => request("write", key, { files, ...(meta === undefined ? {} : { meta }), ...(assets ? { assets } : {}) }, 60000),
    remove: (key) => request("remove", key),
    serve: (key, entry, args) => request("serve", key, { entry, args }, 60000),
  }
}

// ---------------------------------------------------------------- 结果页外部动作（宿主 Octo 弹出本页时提供）
/** 向宿主要当前结果（单文件 HTML） */
export function hostResult(timeoutMs = 15000): Promise<{ html: string; title: string; type: string }> {
  if (!embedded()) return Promise.reject(new Error("请在 Octo 的结果页里使用"))
  const reqId = `res-${Date.now().toString(36)}-${++seq}`
  return new Promise((done, fail) => {
    const timer = setTimeout(() => { window.removeEventListener("message", onMessage); fail(new Error("Octo 没有给出当前结果")) }, timeoutMs)
    function onMessage(e: MessageEvent) {
      const d = e.data as { type?: string; reqId?: string; ok?: boolean; data?: { html: string; title: string; type: string }; error?: string }
      if (e.source !== window.parent || d?.type !== "octo:result" || d.reqId !== reqId) return
      clearTimeout(timer)
      window.removeEventListener("message", onMessage)
      if (d.ok && d.data) done(d.data)
      else fail(new Error(d.error || "没有拿到当前结果"))
    }
    window.addEventListener("message", onMessage)
    window.parent.postMessage({ type: "octo:result:get", reqId }, "*")
  })
}
/** 请宿主关闭承载本页的弹窗 */
export const closeInHost = () => embedded() && window.parent.postMessage({ type: "octo:close" }, "*")
