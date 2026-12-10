// 操作记录：管理台「操作记录」页看的「谁、什么时候、做了什么、改了哪个设计系统、改了什么」。
// 记的是成功的写操作：管理台的导入、上架信息、封面、人员增删改；Octo 设计系统页的发布、回滚。
// 和 mysql-store.ts 的 ds_audit 不同：ds_audit 是底层的文件变更流水（哪些文件变了），这里是给人看的业务记录。
// 正式环境存在 MySQL 的 ds_oplog 表；不接 MySQL 时（仅联调）存在数据目录的 oplog.jsonl（每行一条）。
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

/** 操作类型（中文，直接显示）；新增类型时前端筛选项跟着加 */
export const OP_TYPES = ["导入", "删除设计系统", "修改上架信息", "指定管理员", "启用", "停用", "更换封面", "修改来源", "发布", "回滚", "新增人员", "修改人员", "删除人员"] as const
export type OpType = (typeof OP_TYPES)[number]

export type OpEntry = {
  id: number
  at: string
  /** 操作人工号 */
  actor: string
  type: OpType
  systemId: string | null
  /** 设计系统名称（记录时的名字，之后改名不影响旧记录） */
  systemName: string | null
  /** 一句话说明，列表里直接显示 */
  summary: string
  /** 编辑详情：逐项「改了什么」，展开看 */
  details: string[]
}
export type OpInput = Omit<OpEntry, "id" | "at">
export type OpQuery = { systemId?: string; actor?: string; type?: string; before?: number; limit?: number }

export type OpLog = {
  add(e: OpInput): Promise<void>
  /** 新的在前；before = 上一页最后一条的 id */
  list(q: OpQuery): Promise<OpEntry[]>
}

const clampLimit = (n: number | undefined) => Math.min(Math.max(Math.floor(n ?? 50), 1), 200)

export type OpLogSql = { query: (sql: string, params?: unknown[]) => Promise<unknown> }
type Row = { id: number; at: Date; actor: string; type: string; system_id: string | null; system_name: string | null; summary: string; details: string }

export function mysqlOpLog(db: OpLogSql): OpLog {
  return {
    async add(e) {
      await db.query("INSERT INTO ds_oplog (at, actor, type, system_id, system_name, summary, details) VALUES (?, ?, ?, ?, ?, ?, ?)", [
        new Date(), e.actor.slice(0, 64), e.type, e.systemId, e.systemName?.slice(0, 128) ?? null, e.summary.slice(0, 500), JSON.stringify(e.details),
      ])
    },
    async list(q) {
      const where: string[] = [], args: unknown[] = []
      if (q.systemId) { where.push("system_id = ?"); args.push(q.systemId) }
      if (q.actor) { where.push("actor = ?"); args.push(q.actor) }
      if (q.type) { where.push("type = ?"); args.push(q.type) }
      if (q.before) { where.push("id < ?"); args.push(q.before) }
      args.push(clampLimit(q.limit))
      const [rows] = (await db.query(`SELECT * FROM ds_oplog ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`, args)) as [Row[]]
      return rows.map((r) => ({
        id: Number(r.id), at: new Date(r.at).toISOString(), actor: r.actor, type: r.type as OpType, systemId: r.system_id, systemName: r.system_name,
        summary: r.summary, details: (() => { try { return JSON.parse(r.details) as string[] } catch { return [] } })(),
      }))
    },
  }
}

export function fileOpLog(dataDir: string): OpLog {
  const file = join(dataDir, "oplog.jsonl")
  const all = (): OpEntry[] => {
    if (!existsSync(file)) return []
    const out: OpEntry[] = []
    for (const line of readFileSync(file, "utf8").split("\n")) {
      try { if (line) out.push(JSON.parse(line)) } catch { /* 写到一半的行跳过 */ }
    }
    return out
  }
  let nextId = all().reduce((n, e) => Math.max(n, e.id), 0) + 1
  return {
    async add(e) {
      mkdirSync(dataDir, { recursive: true })
      appendFileSync(file, JSON.stringify({ id: nextId++, at: new Date().toISOString(), ...e }) + "\n")
    },
    async list(q) {
      return all()
        .filter((e) => (!q.systemId || e.systemId === q.systemId) && (!q.actor || e.actor === q.actor) && (!q.type || e.type === q.type) && (!q.before || e.id < q.before))
        .reverse()
        .slice(0, clampLimit(q.limit))
    },
  }
}

// ---------------------------------------------------------------- 详情：上架信息前后对比
type Listing = { name?: string; author?: string; description?: string; status?: string; admins?: string[] }
const short = (s: string | undefined) => {
  const t = (s ?? "").trim()
  return t ? `「${t.length > 40 ? `${t.slice(0, 40)}…` : t}」` : "（空）"
}

/**
 * 上架信息改了什么。names：工号 → 姓名（人员名单），详情里写「姓名（工号）」。
 * 返回类型：只改了管理员 →「指定管理员」；只改了启用状态 →「启用」/「停用」；其他 →「修改上架信息」。
 */
export function describeListing(before: Listing | undefined, after: Listing | undefined, wasDefault: boolean, isDefault: boolean, names: Map<string, string>): { type: OpType; details: string[] } {
  const b = before ?? {}, a = after ?? {}
  const who = (id: string) => (names.get(id) ? `${names.get(id)}（${id}）` : id)
  const details: string[] = []
  const kinds = new Set<string>()
  for (const [k, label] of [["name", "名称"], ["author", "作者"], ["description", "介绍"]] as const)
    if ((b[k] ?? "") !== (a[k] ?? "")) { details.push(`${label}：${short(b[k])} → ${short(a[k])}`); kinds.add("info") }
  const wasOn = b.status !== "disabled", isOn = a.status !== "disabled"
  if (wasOn !== isOn) { details.push(isOn ? "启用" : "停用（Octo 里选不到）"); kinds.add(isOn ? "on" : "off") }
  // 停用时后台会顺带取消默认：算在「停用」里，不单独算一项修改
  if (wasDefault !== isDefault) { details.push(isDefault ? "设为默认" : wasOn && !isOn ? "取消默认（停用后不能做默认）" : "取消默认"); if (isDefault || isOn) kinds.add("info") }
  const ba = b.admins ?? [], aa = a.admins ?? []
  const added = aa.filter((x) => !ba.includes(x)), removed = ba.filter((x) => !aa.includes(x))
  if (added.length) details.push(`添加管理员：${added.map(who).join("、")}`)
  if (removed.length) details.push(`移除管理员：${removed.map(who).join("、")}`)
  if (added.length || removed.length) kinds.add("admins")
  const only = kinds.size === 1 ? [...kinds][0] : ""
  const type: OpType = only === "admins" ? "指定管理员" : only === "on" ? "启用" : only === "off" ? "停用" : "修改上架信息"
  return { type, details }
}
