// 接 MySQL 的集成测试：需要一个真实的 MySQL 8.0。
// 环境变量 DS_TEST_MYSQL=用户:密码@主机:端口（例如 root:testpw@127.0.0.1:33306），没有时整组跳过。
// 每个测试建一个独立的库，测完删掉。
import { afterAll, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import mysql from "mysql2/promise"
import { as } from "./as.ts"
import { listMutable, type MysqlConfig } from "../src/mysql-store.ts"
import { startServer } from "../src/server.ts"
import { seed } from "./seed.ts"

const here = import.meta.dir
const url = process.env.DS_TEST_MYSQL
const pkg = process.env.DS_TEST_PACKAGE ?? path.resolve(here, "../../../交付包/3-设计系统数据/ict.dsimport")
const m = url?.match(/^([^:]+):([^@]*)@([^:]+):(\d+)$/)
const enabled = !!m && existsSync(pkg)
const silent = { log() {}, warn() {}, error() {} } as never

const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-server-mysql-"))
const dbs: string[] = []
afterAll(async () => {
  if (enabled && dbs.length) {
    const c = await admin()
    for (const d of dbs) await c.query(`DROP DATABASE IF EXISTS \`${d}\``)
    await c.end()
  }
  rmSync(tmp, { recursive: true, force: true })
})
const tls = { ssl: { rejectUnauthorized: false } }
const admin = () => mysql.createConnection({ host: m![3], port: Number(m![4]), user: m![1], password: m![2], ...tls })
async function newDb(): Promise<MysqlConfig> {
  const name = `ds_test_${Date.now().toString(36)}_${dbs.length}`
  dbs.push(name)
  const c = await admin()
  await c.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4`)
  await c.end()
  return { host: m![3], port: Number(m![4]), user: m![1], password: m![2], database: name }
}
async function start(dataDir: string, db: MysqlConfig) {
  const s = await startServer({ host: "127.0.0.1", port: 0, auth: true, basePath: "", dataDir, resourcesKit: path.resolve(here, "../resources/design-system-kit"), platformAdmins: ["E9000"], mysql: db, log: silent })
  const base = `http://127.0.0.1:${s.port}`
  const call = async (tok: string, p: string, init: RequestInit = {}) => {
    const r = await fetch(base + as(tok, p), { ...init, headers: { ...(init.body ? { "content-type": "application/json" } : {}) } })
    const t = await r.text()
    let j: any; try { j = JSON.parse(t) } catch { j = t }
    return { status: r.status, body: j }
  }
  return { call, stop: s.stop }
}
async function query<T = any>(db: MysqlConfig, sql: string, args: unknown[] = []) {
  const c = await mysql.createConnection({ host: db.host, port: db.port, user: db.user, password: db.password, database: db.database, ...tls })
  try { return (await c.query(sql, args))[0] as T } finally { await c.end() }
}

// 导入、指定管理员由管理台后端做；这里在启动前用工具包导入（启动时导进空库，操作人记为 system）。
async function propose(call: Awaited<ReturnType<typeof start>>["call"], id: string, text: string) {
  const key = Object.keys((await call("t-admin", `/api/ws/${id}/draft`)).body.tokens)[0]
  const tok = (await call("t-admin", `/api/ws/${id}/admin/source?kind=token&key=${encodeURIComponent(key)}`)).body
  const p = await call("t-admin", `/api/ws/${id}/admin/propose`, { method: "POST", body: JSON.stringify({ kind: "token", key, content: { ...tok.content, description: text }, summary: "测试提案" }) })
  expect(p.status).toBe(200)
  return p.body.pendingId as string
}
const accept = (call: Awaited<ReturnType<typeof start>>["call"], id: string, pid: string) => call("t-admin", `/api/ws/${id}/pending/${pid}/accept`, { method: "POST" })
const proposeAndAccept = async (call: Awaited<ReturnType<typeof start>>["call"], id: string, text: string) => accept(call, id, await propose(call, id, text))

test.skipIf(!enabled)("启动时导入磁盘数据；提案审核写进 MySQL，并记操作人工号", async () => {
  const db = await newDb()
  const data = path.join(tmp, "a")
  const id = await seed(data, pkg, ["E1001"])
  const { call, stop } = await start(data, db)
  try {
    expect((await call("t-platform", "/healthz")).body).toMatchObject({ ok: true, mysql: "ok" })
    const store = path.join(data, "ds-store")
    const docs = await query<Array<{ path: string; sha256: string }>>(db, "SELECT path, sha256 FROM ds_doc ORDER BY path")
    expect(docs.map((d) => d.path)).toEqual(listMutable(store))
    expect(docs.some((d) => d.path === `${id}/source/system.json`)).toBe(true)
    expect(docs.some((d) => d.path.includes("/releases/") || d.path.includes("/preview/"))).toBe(false)
    const reg = (await query<Array<{ content: Buffer }>>(db, "SELECT content FROM ds_doc WHERE path = 'registry.json'"))[0].content
    expect(JSON.parse(reg.toString("utf8")).systems[id].admins).toEqual(["E1001"])

    expect((await proposeAndAccept(call, id, "MySQL 测试")).status).toBe(200)
    const audit = await query<Array<{ actor: string; system_id: string | null; changed: number }>>(db, "SELECT actor, system_id, changed FROM ds_audit ORDER BY id")
    expect(audit.map((a) => a.actor)).toEqual(expect.arrayContaining(["system", "E1001"]))
    expect(audit.filter((a) => a.actor === "E1001").every((a) => a.system_id === id && a.changed > 0)).toBe(true)
    const tokensDoc = (await query<Array<{ content: Buffer; updated_by: string }>>(db, `SELECT content, updated_by FROM ds_doc WHERE path = ?`, [`${id}/source/tokens.json`]))[0]
    expect(tokensDoc.updated_by).toBe("E1001")
    expect(tokensDoc.content.toString("utf8")).toContain("MySQL 测试")
    // 每次提交都换数据版本（多个后台进程据此知道别人写过）
    expect((await query<Array<{ v: string }>>(db, "SELECT v FROM ds_meta WHERE k = 'gen'"))[0].v).toMatch(/^[0-9a-f]{12}-\d+$/)
  } finally { await stop() }
}, 300_000)

test.skipIf(!enabled)("重启时以 MySQL 为准：磁盘上被改、被删、多出来的可编辑文件都会对齐", async () => {
  const db = await newDb()
  const data = path.join(tmp, "b")
  const id = await seed(data, pkg, ["E1001"])
  let s = await start(data, db)
  await s.stop()

  const store = path.join(data, "ds-store")
  const before = listMutable(store)
  const sysFile = path.join(store, id, "source/system.json")
  const original = readFileSync(sysFile)
  writeFileSync(sysFile, "{}")                                    // 被改
  rmSync(path.join(store, "registry.json"))                      // 被删
  writeFileSync(path.join(store, id, "source/extra.json"), "{}")  // 多出来

  s = await start(data, db)
  try {
    expect(listMutable(store)).toEqual(before)
    expect(readFileSync(sysFile).equals(original)).toBe(true)
    expect((await s.call("t-platform", "/api/list")).body.systems.map((x: any) => x.id)).toEqual([id])
  } finally { await s.stop() }
}, 300_000)

test.skipIf(!enabled)("数据库是空的、磁盘上已有数据：启动时导入", async () => {
  const data = path.join(tmp, "c")
  await seed(data, pkg, ["E1001"])
  let s = await start(data, await newDb())
  await s.stop()
  const db2 = await newDb()
  s = await start(data, db2)
  try {
    const n = (await query<Array<{ n: number }>>(db2, "SELECT COUNT(*) AS n FROM ds_doc"))[0].n
    expect(Number(n)).toBe(listMutable(path.join(data, "ds-store")).length)
    expect((await query<Array<{ actor: string }>>(db2, "SELECT actor FROM ds_audit"))[0].actor).toBe("system")
  } finally { await s.stop() }
}, 300_000)

test.skipIf(!enabled)("写数据库失败：返回 503，磁盘恢复原样，数据库不变", async () => {
  const db = await newDb()
  const data = path.join(tmp, "d")
  const id = await seed(data, pkg, ["E1001"])
  const s = await start(data, db)
  try {
    const tokFile = path.join(data, "ds-store", id, "source", "tokens.json")
    const before = readFileSync(tokFile, "utf8")
    const pid = await propose(s.call, id, "生效")
    await query(db, "CREATE TRIGGER ds_doc_block BEFORE UPDATE ON ds_doc FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'blocked for test'")
    const r = await accept(s.call, id, pid)
    expect(r.status).toBe(503)
    expect(r.body.code).toBe("DB_WRITE_FAILED")
    expect(readFileSync(tokFile, "utf8")).toBe(before)
    await query(db, "DROP TRIGGER ds_doc_block")
    // 恢复后可以正常写（提案还在）
    expect((await accept(s.call, id, pid)).status).toBe(200)
    const doc = (await query<Array<{ content: Buffer }>>(db, "SELECT content FROM ds_doc WHERE path = ?", [`${id}/source/tokens.json`]))[0].content
    expect(doc.toString("utf8")).toContain("生效")
  } finally { await s.stop() }
}, 300_000)

test.skipIf(!enabled)("人员名单存在 ds_person 表，重启后还在", async () => {
  const db = await newDb()
  const data = path.join(tmp, "people")
  let s = await start(data, db)
  try {
    expect((await s.call("t-platform", "/admin-api/people", { method: "POST", body: JSON.stringify({ employeeId: "E2001", name: "李四" }) })).status).toBe(201)
    expect((await s.call("t-platform", "/admin-api/people", { method: "POST", body: JSON.stringify({ employeeId: "E2001", name: "重复" }) })).status).toBe(409)
    expect((await s.call("t-platform", "/admin-api/people/E2001", { method: "PATCH", body: JSON.stringify({ name: "李四四" }) })).status).toBe(200)
  } finally { await s.stop() }
  expect(await query(db, "SELECT employee_id, name, created_by FROM ds_person")).toEqual([{ employee_id: "E2001", name: "李四四", created_by: "E9000" }])
  s = await start(data, db)
  try {
    expect((await s.call("t-platform", "/admin-api/people")).body.people.map((p: any) => p.name)).toEqual(["李四四"])
    expect((await s.call("t-platform", "/admin-api/people/E2001", { method: "DELETE" })).status).toBe(200)
    expect(await query(db, "SELECT * FROM ds_person")).toEqual([])
  } finally { await s.stop() }
})

test.skipIf(!enabled)("操作记录存在 ds_oplog 表，可按类型筛选", async () => {
  const db = await newDb()
  const s = await start(path.join(tmp, "oplog"), db)
  try {
    await s.call("t-platform", "/admin-api/people", { method: "POST", body: JSON.stringify({ employeeId: "E2001", name: "李四" }) })
    await s.call("t-platform", "/admin-api/people/E2001", { method: "DELETE" })
    const all = (await s.call("t-platform", "/admin-api/oplog")).body.entries
    expect(all.map((e: any) => [e.type, e.actor, e.summary])).toEqual([["删除人员", "E9000", "删除 李四（E2001）"], ["新增人员", "E9000", "新增 李四（E2001）"]])
    expect(Math.abs(Date.parse(all[0].at) - Date.now())).toBeLessThan(60_000)
    expect((await s.call("t-platform", `/admin-api/oplog?type=${encodeURIComponent("新增人员")}`)).body.entries.length).toBe(1)
    expect(await query(db, "SELECT COUNT(*) AS n FROM ds_oplog")).toEqual([{ n: 2 }])
  } finally { await s.stop() }
})

test.skipIf(!enabled)("删除设计系统：数据库里的可编辑文件一起删掉，重启后不会回来", async () => {
  const db = await newDb()
  const data = path.join(tmp, "del")
  const id = await seed(data, pkg, ["E1001"])
  let s = await start(data, db)
  try {
    expect((await query(db, "SELECT COUNT(*) AS n FROM ds_doc WHERE path LIKE ?", [`${id}/%`]))[0].n).toBeGreaterThan(0)
    expect((await s.call("t-platform", `/admin-api/systems/${id}`, { method: "DELETE" })).status).toBe(200)
    expect((await query(db, "SELECT COUNT(*) AS n FROM ds_doc WHERE path LIKE ?", [`${id}/%`]))[0].n).toBe(0)
  } finally { await s.stop() }
  s = await start(data, db)
  try {
    expect((await s.call("t-platform", "/admin-api/systems")).body.systems).toEqual([])
    expect(existsSync(path.join(data, "ds-store", id, "source"))).toBe(false)
  } finally { await s.stop() }
})
