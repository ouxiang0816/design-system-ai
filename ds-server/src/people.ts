// 人员名单：管理台「人员管理」维护的 姓名 + 工号。
// 用途：管理台指定设计系统管理员时从名单里选人；设计系统页的「作者」在权限平台查不到名字时用名单里的姓名。
// 头像不存：前端按工号拼 w3 头像地址。
// 正式环境存在 MySQL 的 ds_person 表；不接 MySQL 时（仅联调）存在数据目录的 people.json。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

export type Person = { employeeId: string; name: string; createdAt: string; createdBy: string; updatedAt: string }

export type PeopleStore = {
  list(): Promise<Person[]>
  get(employeeId: string): Promise<Person | undefined>
  /** 新增；工号已存在时返回 false */
  add(p: { employeeId: string; name: string }, by: string): Promise<boolean>
  /** 改姓名；工号不存在时返回 false */
  rename(employeeId: string, name: string): Promise<boolean>
  /** 删除；工号不存在时返回 false */
  remove(employeeId: string): Promise<boolean>
}

/** 工号：字母、数字、下划线、短横线，1–64 位（和身份模块认出的工号同一个写法） */
export const validEmployeeId = (v: string) => /^[A-Za-z0-9_-]{1,64}$/.test(v)
export const MAX_NAME = 32

/** MySQL 版：表结构在 mysql-store.ts 的 SCHEMA 里 */
export type PeopleSql = {
  query: (sql: string, params?: unknown[]) => Promise<unknown>
}
type Row = { employee_id: string; name: string; created_at: Date; created_by: string; updated_at: Date }
const fromRow = (r: Row): Person => ({
  employeeId: r.employee_id, name: r.name, createdBy: r.created_by,
  createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString(),
})

export function mysqlPeople(db: PeopleSql): PeopleStore {
  const rows = async (sql: string, params: unknown[] = []) => ((await db.query(sql, params)) as [Row[]])[0]
  const affected = async (sql: string, params: unknown[]) => Number(((await db.query(sql, params)) as [{ affectedRows: number }])[0].affectedRows)
  return {
    async list() { return (await rows("SELECT * FROM ds_person ORDER BY created_at, employee_id")).map(fromRow) },
    async get(id) { const r = (await rows("SELECT * FROM ds_person WHERE employee_id = ?", [id]))[0]; return r ? fromRow(r) : undefined },
    async add(p, by) {
      try {
        // 时间由本进程写入（不用数据库默认值）：读写都按同一个时区换算，不受 MySQL 服务器时区影响
        const now = new Date()
        await db.query("INSERT INTO ds_person (employee_id, name, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)", [p.employeeId, p.name, by.slice(0, 64), now, now])
        return true
      } catch (e) {
        if ((e as { code?: string }).code === "ER_DUP_ENTRY") return false
        throw e
      }
    },
    async rename(id, name) { return (await affected("UPDATE ds_person SET name = ?, updated_at = ? WHERE employee_id = ?", [name, new Date(), id])) > 0 },
    async remove(id) { return (await affected("DELETE FROM ds_person WHERE employee_id = ?", [id])) > 0 },
  }
}

/** 文件版（仅联调）：<dataDir>/people.json，整份读写，写时先写临时文件再改名 */
export function filePeople(dataDir: string): PeopleStore {
  const file = join(dataDir, "people.json")
  const read = (): Person[] => {
    if (!existsSync(file)) return []
    try { return (JSON.parse(readFileSync(file, "utf8")) as { people?: Person[] }).people ?? [] } catch { return [] }
  }
  const write = (people: Person[]) => {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file + ".tmp", JSON.stringify({ people }, null, 2))
    renameSync(file + ".tmp", file)
  }
  return {
    async list() { return read() },
    async get(id) { return read().find((p) => p.employeeId === id) },
    async add(p, by) {
      const all = read()
      if (all.some((x) => x.employeeId === p.employeeId)) return false
      const now = new Date().toISOString()
      write([...all, { employeeId: p.employeeId, name: p.name, createdAt: now, createdBy: by, updatedAt: now }])
      return true
    },
    async rename(id, name) {
      const all = read()
      const p = all.find((x) => x.employeeId === id)
      if (!p) return false
      Object.assign(p, { name, updatedAt: new Date().toISOString() })
      write(all)
      return true
    },
    async remove(id) {
      const all = read()
      const left = all.filter((x) => x.employeeId !== id)
      if (left.length === all.length) return false
      write(left)
      return true
    },
  }
}
