// 设计系统页调后台（ds-server）的接口：/design-system-server/api/*、/design-system-server/ws/*（管理台用 /design-system-server/admin-api/*）。
// 身份（统一登录门户方案）：有 localStorage.userInfo 时，每个请求的查询串带 account、name；匿名不带，读类接口照常用。
import { getUserInfo, withUserParams } from "@ds-web/shared/auth"

// 后台 ds-server 的接口前缀（内网域名下挂了很多服务，接口统一在 /design-system-server 下）；VITE_DS_SERVER 可改
const API = import.meta.env.VITE_DS_SERVER ?? "/design-system-server"

export type DsItem = {
  id: string
  name: string
  author: string
  description?: string
  cover: string
  coverUrl?: string
  managed: boolean
  version?: string
  dirty?: boolean
  linked?: number
  siteUrl: string
  canManage?: boolean
  skillName?: string
  skillZipUrl?: string
  authors?: { employeeId: string; name: string }[]
  isDefault?: boolean
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(withUserParams(`${API}${path}`), { cache: "no-store", credentials: "same-origin", ...init })
  const text = await res.text()
  let body: { error?: string } & Record<string, unknown> = {}
  try { body = text ? JSON.parse(text) : {} } catch { throw new ApiError(res.ok ? "服务返回的不是 JSON" : `服务出错（${res.status}）`, res.status) }
  if (!res.ok) throw new ApiError(body.error ?? `请求失败（${res.status}）`, res.status)
  return body as T
}

export type DraftFiles = Record<string, string> // 相对路径 → base64
const ws = (id: string) => `/api/ws/${encodeURIComponent(id)}`
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })

export const api = {
  list: () => call<{ systems: DsItem[] }>("/api/list").then((r) => r.systems),
  /** 编辑数据包（12-11）：来源 + edit.html / preview.html + 本机编辑引擎；写到会话工作目录的 ds-draft-<id>/ */
  editPackage: (id: string) => call<{ meta: Record<string, unknown>; files: DraftFiles; assets: DraftFiles }>(`${ws(id)}/edit-package`),
  /** Pixso（后台代为调用，每人各自授权） */
  pixsoStatus: () => call<{ status: "connected" | "disconnected" }>("/api/pixso/status"),
  pixsoConnect: () => call<{ authorizeUrl: string }>("/api/pixso/connect", json("POST", {})),
  pixsoImport: (html: string, targetUrl: string) => call<PixsoImportResult>("/api/pixso/import", json("POST", { html, targetUrl })),
}
export type PixsoImportResult = {
  steps: string[]
  fileUrl: string
  slots: Array<{ slot: string; nodeId: string; name?: string; component?: string }>
  results: Array<{ slot: string; status: string; mainName?: string; error?: string }>
}

/**
 * 设计系统网站地址。网站不设门槛（子资源不带参数也能打开）；用户字段放在 # 后面（不发给服务器），
 * 网站脚本据此进入管理模式、调接口时拼上 account / name，打点也靠它。匿名时只带 embed=1。
 */
/** 后台地址（绝对地址，交给本机编辑引擎：发布、版本记录等转给它） */
export const serverBase = () => new URL(API, location.href).href.replace(/\/+$/, "")

/** 本机编辑引擎上的编辑页地址（本机草稿模式，可编辑、可发布） */
export const localEditUrl = (origin: string, id: string) => {
  const u = getUserInfo()
  const h = new URLSearchParams({ embed: "1", in: "session", ...(u ? { account: u.account, name: u.nickName } : {}) })
  return `${origin}/ws/${encodeURIComponent(id)}/local/${encodeURIComponent(u?.account ?? "anonymous")}/index.html#${h}`
}

export const siteUrl = (item: DsItem, opts: { local?: boolean } = {}) => {
  const u = getUserInfo()
  let [path] = item.siteUrl.split("#")
  // 本机草稿模式：<前缀>/ws/<id>/local/<工号>/…（内容是这个人的本机草稿，可编辑）；否则是发布内容（只读）
  // 后台权限校验没开时（这一期默认），没登录的人记为 anonymous，草稿工作区也按这个名字
  if (opts.local) path = path.replace(/\/index\.html$/, `/local/${encodeURIComponent(u?.account ?? "anonymous")}/index.html`)
  const h = new URLSearchParams({ embed: "1", ...(u ? { account: u.account, name: u.nickName } : {}) })
  // 列表里的 siteUrl 由后台给出，已经带接口前缀
  return `${path}#${h}`
}
export const coverUrl = (item: DsItem) => (item.coverUrl ? item.coverUrl : `${import.meta.env.BASE_URL}ds-assets/${item.cover}`)
