// 身份接缝：从请求里认出「这是哪个工号」。内网接入时替换成自己的实现。
//
// 约定：一个模块，默认导出 (req) => Promise<User | null>。返回 null 表示未登录（401）。
//   · 请求来自 Octo 桌面端：桌面端在转发时带 Authorization: Bearer <登录凭证>（凭证从哪来见桌面端 ds-remote.json）。
//   · 请求来自管理后台网页：同样读 Authorization，或者读内网单点登录写的 Cookie——由内网实现决定。
// 不要信任请求里自报的工号（例如 x-employee-id），必须由凭证解析出来。
import { readFileSync, statSync } from "node:fs"
import type { IncomingMessage } from "node:http"
import { pathToFileURL } from "node:url"

export type User = { employeeId: string; name?: string }
export type Identify = (req: IncomingMessage) => Promise<User | null>
/**
 * 按工号查名字和头像（设计系统页头部的「作者」= 这个设计系统的管理员）。
 * 内网对接权限管理平台：身份模块再导出一个 profiles(ids) => Promise<{ [工号]: { name, avatar } }>，
 * avatar 是浏览器能直接打开的图片地址。查不到的工号不返回即可（显示工号、默认头像）。
 */
export type Profile = { name?: string; avatar?: string }
export type Profiles = (employeeIds: string[]) => Promise<Record<string, Profile>>

export function bearerOf(req: IncomingMessage): string | undefined {
  const h = String(req.headers.authorization ?? "")
  const m = h.match(/^Bearer\s+(.+)$/i)
  return m?.[1]?.trim() || undefined
}
/** 联调用：管理后台网页的图片、预览框没法加请求头，从 Cookie ds_token 读令牌。 */
export function cookieToken(req: IncomingMessage): string | undefined {
  const m = String(req.headers.cookie ?? "").match(/(?:^|;\s*)ds_token=([^;]+)/)
  return m ? decodeURIComponent(m[1]) : undefined
}

/**
 * 参考实现（仅用于联调和本机验证）：tokens.json = { "<令牌>": "<工号>" 或 { employeeId, name } }。
 * 文件改了会自动重新读取。正式环境请换成内网的凭证校验（见 README「身份接入」）。
 */
export function tokensFileIdentity(file: string): Identify {
  let cache: { mtime: number; map: Record<string, string | User> } | undefined
  const load = () => {
    const mtime = statSync(file).mtimeMs
    if (!cache || cache.mtime !== mtime) cache = { mtime, map: JSON.parse(readFileSync(file, "utf8")) }
    return cache.map
  }
  return async (req) => {
    const t = bearerOf(req) ?? cookieToken(req)
    if (!t) return null
    const v = load()[t]
    if (!v) return null
    return typeof v === "string" ? { employeeId: v } : v
  }
}

/** 联调用：tokens.json 里写了 { employeeId, name, avatar } 的，按工号给出名字和头像。 */
export function tokensFileProfiles(file: string): Profiles {
  return async (ids) => {
    const map = JSON.parse(readFileSync(file, "utf8")) as Record<string, string | (User & { avatar?: string })>
    const out: Record<string, Profile> = {}
    for (const v of Object.values(map))
      if (typeof v === "object" && ids.includes(v.employeeId)) out[v.employeeId] = { name: v.name, avatar: v.avatar }
    return out
  }
}

/** 身份模块里可选的 profiles 导出（对接权限管理平台查名字和头像）；没有就返回 undefined。 */
export async function moduleProfiles(modulePath: string): Promise<Profiles | undefined> {
  const mod = (await import(pathToFileURL(modulePath).href)) as { profiles?: Profiles }
  return typeof mod.profiles === "function" ? mod.profiles : undefined
}

/** 加载内网自己的身份模块（默认导出一个 Identify 函数）。 */
export async function moduleIdentity(modulePath: string): Promise<Identify> {
  const mod = (await import(pathToFileURL(modulePath).href)) as { default?: Identify }
  if (typeof mod.default !== "function") throw new Error(`身份模块 ${modulePath} 需要默认导出 (req) => Promise<{ employeeId } | null>`)
  return mod.default
}
