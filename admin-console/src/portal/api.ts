// 设计系统页调后台（ds-server）的接口。和管理台同一个后端：/api/* 给设计系统页，/admin-api/* 给管理台。
// 身份：有 uiplusToken 时用 Authorization: Bearer 带上；没有时靠同域 Cookie（门户登录写的）。
import { getUiplusToken } from "../utils/user"

const API = import.meta.env.VITE_DS_API ?? ""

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
  loginUrl?: string
  constructor(message: string, status: number, loginUrl?: string) {
    super(message)
    this.status = status
    this.loginUrl = loginUrl
  }
}

export const authHeaders = (): Record<string, string> => {
  const t = getUiplusToken()
  return t ? { authorization: `Bearer ${t}` } : {}
}

export async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set("x-ds-request", "1")
  for (const [k, v] of Object.entries(authHeaders())) headers.set(k, v)
  const res = await fetch(`${API}${path}`, { cache: "no-store", credentials: "same-origin", ...init, headers })
  const text = await res.text()
  let body: { error?: string; loginUrl?: string } & Record<string, unknown> = {}
  try { body = text ? JSON.parse(text) : {} } catch { throw new ApiError(res.ok ? "服务返回的不是 JSON" : `服务出错（${res.status}）`, res.status) }
  if (!res.ok) throw new ApiError(body.error ?? `请求失败（${res.status}）`, res.status, body.loginUrl)
  return body as T
}

export type DraftFiles = Record<string, string> // 相对路径 → base64
const ws = (id: string) => `/api/ws/${encodeURIComponent(id)}`
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })

export const api = {
  list: () => call<{ systems: DsItem[] }>("/api/list").then((r) => r.systems),
  /** 本机草稿（草稿放在管理员自己的电脑上，服务端只做临时工作区） */
  localBase: (id: string) => call<{ baseRelease: string | null; hash: string; files: DraftFiles }>(`${ws(id)}/local-draft/base`),
  putLocal: (id: string, files: DraftFiles, baseRelease: string | null) =>
    call<{ hash: string; reloaded: boolean; ok: boolean }>(`${ws(id)}/local-draft`, json("PUT", { files, baseRelease })),
  getLocal: (id: string) => call<{ hash: string; baseRelease: string | null; files: DraftFiles }>(`${ws(id)}/local-draft`),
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

/** 设计系统网站地址：带上令牌（放在 # 后面，不会发给服务器），网站据此进入管理模式、调接口时带上身份 */
export const siteUrl = (item: DsItem, opts: { local?: boolean } = {}) => {
  const t = getUiplusToken()
  let [path] = item.siteUrl.split("#")
  // 本机草稿模式：/ws/<id>/local/…（内容是本机草稿，可编辑）；否则是发布内容（只读）
  if (opts.local) path = path.replace(/\/index\.html$/, "/local/index.html")
  // 网站页面本身是 iframe 导航，带不了请求头：令牌放在 ds_token 参数里给后台认；# 后面的给网站脚本用（之后的请求带 Authorization）
  return `${API}${path}${t ? `${path.includes("?") ? "&" : "?"}ds_token=${encodeURIComponent(t)}` : ""}#token=${encodeURIComponent(t || "cookie")}`
}
export const coverUrl = (item: DsItem) => (item.coverUrl ? `${API}${item.coverUrl}` : `${import.meta.env.BASE_URL}ds-assets/${item.cover}`)
