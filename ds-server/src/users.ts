// 用户字段（按《设计系统接入统一登录门户方案》）：服务不做鉴权。
//   · 前端从 localStorage.userInfo 读身份，每个请求的查询串带 account（工号）、name（姓名，可缺省）；
//   · 后端只消费这两个参数，不校验凭证、不反查任何服务。权限（平台管理员、设计系统管理员）按 account 匹配，只是功能开关；
//   · 没带 account 就是匿名：公开读类接口照常服务，权限类操作 403。
// 名字缓存 ds_user：请求带来的 name 新增或有变化时顺手写进去，服务端要显示「别人」的名字时查它（没有独立的上报接口）。
// 正式环境存在 MySQL 的 ds_user 表；不接 MySQL 时（仅联调）存在数据目录的 users.json。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"

/** employeeId 为空字符串表示匿名 */
export type User = { employeeId: string; name?: string }

const ACCOUNT = /^[A-Za-z0-9_-]{1,64}$/
export const MAX_USER_NAME = 128

/** 从请求地址的查询串取用户字段；工号格式不对按匿名处理 */
export function userFromQuery(params: URLSearchParams): User {
  const account = (params.get("account") ?? "").trim()
  if (!ACCOUNT.test(account)) return { employeeId: "" }
  const name = (params.get("name") ?? "").trim().slice(0, MAX_USER_NAME)
  return name ? { employeeId: account, name } : { employeeId: account }
}

export type UserNames = {
  /** 请求带来的名字：和内存里记的不一样时写入 */
  remember(user: User): Promise<void>
  /** 工号 → 名字（查不到的不返回） */
  names(ids: string[]): Promise<Map<string, string>>
}

export type UsersSql = { query: (sql: string, params?: unknown[]) => Promise<unknown> }

function withCache(load: (ids: string[]) => Promise<Map<string, string>>, save: (id: string, name: string) => Promise<void>): UserNames {
  const cache = new Map<string, string>()
  return {
    async remember(user) {
      if (!user.employeeId || !user.name || cache.get(user.employeeId) === user.name) return
      cache.set(user.employeeId, user.name)
      await save(user.employeeId, user.name)
    },
    async names(ids) {
      const want = [...new Set(ids.filter(Boolean))]
      const miss = want.filter((id) => !cache.has(id))
      if (miss.length) for (const [id, name] of await load(miss)) cache.set(id, name)
      return new Map(want.filter((id) => cache.has(id)).map((id) => [id, cache.get(id)!]))
    },
  }
}

export function mysqlUsers(db: UsersSql): UserNames {
  return withCache(
    async (ids) => {
      const [rows] = (await db.query(`SELECT employee_id, name FROM ds_user WHERE employee_id IN (${ids.map(() => "?").join(",")})`, ids)) as [{ employee_id: string; name: string }[]]
      return new Map(rows.map((r) => [r.employee_id, r.name]))
    },
    async (id, name) => {
      await db.query("INSERT INTO ds_user (employee_id, name, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), updated_at = VALUES(updated_at)", [id, name, new Date()])
    },
  )
}

/** 文件版（仅联调）：<dataDir>/users.json = { "<工号>": "<姓名>" } */
export function fileUsers(dataDir: string): UserNames {
  const file = join(dataDir, "users.json")
  const read = (): Record<string, string> => {
    if (!existsSync(file)) return {}
    try { return JSON.parse(readFileSync(file, "utf8")) as Record<string, string> } catch { return {} }
  }
  return withCache(
    async (ids) => {
      const all = read()
      return new Map(ids.filter((id) => typeof all[id] === "string").map((id) => [id, all[id]]))
    },
    async (id, name) => {
      const all = read()
      all[id] = name
      mkdirSync(dataDir, { recursive: true })
      writeFileSync(file + ".tmp", JSON.stringify(all, null, 2))
      renameSync(file + ".tmp", file)
    },
  )
}
