// 管理台接口 /admin-api/* 的权限与流程测试（12-09 从 ds-admin-server 合并到 ds-server；不接 MySQL）：临时数据目录 + 测试用工号（用户字段随查询串传，见 as.ts）。
// 导入用的设计系统包：环境变量 DS_TEST_PACKAGE，默认取交付包里的 ICT 数据；找不到时只跑权限部分。
import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { startServer } from "../src/server.ts"
import { as } from "./as.ts"

const here = import.meta.dir
const pkg = process.env.DS_TEST_PACKAGE ?? path.resolve(here, "../../../交付包/3-设计系统数据/ict.dsimport")
const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-admin-test-"))
const silent = { log() {}, warn() {}, error() {} }
const kitDir = path.resolve(here, "../resources/design-system-kit")
let base = "", stop: () => Promise<void>

const call = async (tok: string | null, p: string, init: RequestInit = {}) => {
  const r = await fetch(base + as(tok, p), { ...init, headers: { ...(typeof init.body === "string" ? { "content-type": "application/json" } : {}), ...(init.headers as Record<string, string>) } })
  const t = await r.text()
  let j: any; try { j = JSON.parse(t) } catch { j = t }
  return { status: r.status, body: j, type: r.headers.get("content-type") }
}

beforeAll(async () => {
  // 12-21：导入检查的渲染不在这里测（工具包自己的测试覆盖）；bun 里反复启动浏览器会偶发卡死
  const s = await startServer({ host: "127.0.0.1", port: 0, auth: true, basePath: "", dataDir: path.join(tmp, "data"), resourcesKit: kitDir, platformAdmins: ["E9000"], log: silent, render: async () => [] })
  base = `http://127.0.0.1:${s.port}`
  stop = s.stop
})
afterAll(async () => { await stop?.(); rmSync(tmp, { recursive: true, force: true }) })

test("同一个后端：设计系统页接口和管理台接口都在", async () => {
  expect((await call(null, "/healthz")).body).toMatchObject({ ok: true, mysql: "off" })
  expect((await call("t-platform", "/api/list")).status).toBe(200)
  expect((await call("t-platform", "/admin-api/systems")).status).toBe(200)
  expect((await call("t-platform", "/admin/")).status).toBe(404)
})

test("缺 account 或不是平台管理员 403（没有 401、没有 loginUrl）；写请求不需要防跨站标记", async () => {
  const r = await call(null, "/admin-api/systems")
  expect(r.status).toBe(403)
  expect(r.body).not.toHaveProperty("loginUrl")
  expect((await call("t-admin", "/admin-api/systems")).status).toBe(403)
  expect((await call("t-platform", "/admin-api/systems")).body).toMatchObject({ ok: true, systems: [] })
  expect((await call("t-platform", "/admin-api/systems/none/listing", { method: "PATCH", body: "{}" })).status).not.toBe(403)
})

test.skipIf(!existsSync(pkg))("导入检查 → 导入 → 上架信息 → 封面 → 读来源", async () => {
  const ins = await call("t-platform", "/admin-api/inspect", { method: "POST", body: JSON.stringify({ path: pkg }) })
  expect(ins.status).toBe(200)
  expect(ins.body.ok).toBe(true)
  const index = await call("t-platform", `/admin-api/inspect/${ins.body.previewId}/site/components/index.json`)
  expect(index.body.items.length).toBeGreaterThan(0)

  expect((await call("t-platform", "/admin-api/import?confirm=1", { method: "POST", body: JSON.stringify({ path: pkg }) })).status).toBe(200)
  const id = (await call("t-platform", "/admin-api/systems")).body.systems[0].id as string
  const l = await call("t-platform", `/admin-api/systems/${id}/listing`, { method: "PATCH", body: JSON.stringify({ admins: ["E1001"], description: "测试说明" }) })
  expect(l.status).toBe(200)
  expect((await call("t-platform", `/admin-api/systems/${id}`)).body.system).toMatchObject({ admins: ["E1001"], description: "测试说明" })
  expect((await call("t-platform", `/admin-api/systems/${id}/imports`)).body.imports.length).toBe(1)

  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")
  expect((await call("t-platform", `/admin-api/systems/${id}/cover`, { method: "PUT", headers: { "content-type": "image/png" }, body: png })).status).toBe(200)
  const cover = await call("t-platform", `/admin-api/systems/${id}/cover`)
  expect(cover.status).toBe(200)
  expect(cover.type).toContain("image/png")
  // 管理台里的预览页和封面是 iframe / <img> 子资源，带不上用户字段：只读、不设门槛
  expect((await call(null, `/admin-api/systems/${id}/cover`)).status).toBe(200)
  expect((await call(null, `/admin-api/inspect/${ins.body.previewId}/site/components/index.json`)).status).toBe(200)
  expect((await call(null, `/admin-api/systems/${id}/source/tokens`)).status).toBe(403)

  expect(Object.keys((await call("t-platform", `/admin-api/systems/${id}/source/tokens`)).body.content.tokens).length).toBeGreaterThan(0)
}, 300_000)

test("人员管理：新增、查重、改名、删除，只给平台管理员", async () => {
  expect((await call("t-admin", "/admin-api/people")).status).toBe(403)
  expect((await call("t-platform", "/admin-api/people", { method: "POST", body: JSON.stringify({ employeeId: "E 1", name: "x" }) })).status).toBe(400)
  expect((await call("t-platform", "/admin-api/people", { method: "POST", body: JSON.stringify({ employeeId: "E2001", name: "  " }) })).status).toBe(400)
  const add = await call("t-platform", "/admin-api/people", { method: "POST", body: JSON.stringify({ employeeId: " E2001 ", name: " 李四 " }) })
  expect(add.status).toBe(201)
  expect(add.body.person).toMatchObject({ employeeId: "E2001", name: "李四", createdBy: "E9000" })
  expect((await call("t-platform", "/admin-api/people", { method: "POST", body: JSON.stringify({ employeeId: "E2001", name: "重复" }) })).status).toBe(409)
  expect((await call("t-platform", "/admin-api/people", { method: "POST", body: JSON.stringify({ employeeId: "E9000", name: "平台" }) })).status).toBe(201)
  expect((await call("t-platform", "/admin-api/people/E2001", { method: "PATCH", body: JSON.stringify({ name: "李四四" }) })).body.person.name).toBe("李四四")
  expect((await call("t-platform", "/admin-api/people/NOPE", { method: "PATCH", body: JSON.stringify({ name: "x" }) })).status).toBe(404)
  const list = (await call("t-platform", "/admin-api/people")).body.people
  expect(list.map((p: any) => [p.employeeId, p.name, p.platformAdmin])).toEqual([["E2001", "李四四", false], ["E9000", "平台", true]])
  expect((await call("t-platform", "/admin-api/people/E2001", { method: "DELETE" })).status).toBe(200)
  expect((await call("t-platform", "/admin-api/people/E2001", { method: "DELETE" })).status).toBe(404)
  expect((await call("t-platform", "/admin-api/people/E9000", { method: "DELETE" })).status).toBe(200)
})

test.skipIf(!existsSync(pkg))("人员管理：管理员不能直接删；设计系统页作者用名单里的姓名", async () => {
  const id = (await call("t-platform", "/admin-api/systems")).body.systems[0].id as string
  await call("t-platform", "/admin-api/people", { method: "POST", body: JSON.stringify({ employeeId: "E1001", name: "张三" }) })
  await call("t-platform", `/admin-api/systems/${id}/listing`, { method: "PATCH", body: JSON.stringify({ admins: ["E1001"] }) })
  expect((await call("t-platform", "/admin-api/people")).body.people[0].systems).toEqual([{ id, name: expect.any(String) }])
  const del = await call("t-platform", "/admin-api/people/E1001", { method: "DELETE" })
  expect(del.status).toBe(409)
  expect(del.body.error).toContain("先在上架信息里移除")
  const row = (await call("t-platform", "/api/list")).body.systems.find((s: any) => s.id === id)
  expect(row.authors).toEqual([{ employeeId: "E1001", name: "张三", avatar: "" }])
})

test.skipIf(!existsSync(pkg))("操作记录：导入、上架信息、人员增删改都记下来，只给平台管理员看", async () => {
  expect((await call("t-admin", "/admin-api/oplog")).status).toBe(403)
  const id = (await call("t-platform", "/admin-api/systems")).body.systems[0].id as string
  await call("t-platform", "/admin-api/people", { method: "POST", body: JSON.stringify({ employeeId: "E3001", name: "王五" }) })
  await call("t-platform", `/admin-api/systems/${id}/listing`, { method: "PATCH", body: JSON.stringify({ admins: ["E1001", "E3001"] }) })
  await call("t-platform", `/admin-api/systems/${id}/listing`, { method: "PATCH", body: JSON.stringify({ enabled: false }) })
  await call("t-platform", `/admin-api/systems/${id}/listing`, { method: "PATCH", body: JSON.stringify({ name: "新名字", description: "新的介绍" }) })
  await call("t-platform", `/admin-api/systems/${id}/listing`, { method: "PATCH", body: JSON.stringify({ name: "新名字" }) }) // 没有变化，不记
  expect((await call("t-platform", `/admin-api/systems/${id}/listing`, { method: "PATCH", body: JSON.stringify({ name: "" }) })).status).toBeGreaterThanOrEqual(400) // 失败，不记
  const all = (await call("t-platform", "/admin-api/oplog")).body
  expect(all.types).toContain("导入")
  const [rename, off, admins, addP] = all.entries
  expect(rename).toMatchObject({ actor: "E9000", type: "修改上架信息", systemId: id, systemName: "新名字", summary: "修改：名称、介绍" })
  expect(rename.details[0]).toMatch(/^名称：「.+」 → 「新名字」$/)
  expect(off).toMatchObject({ type: "停用", details: ["停用（Octo 里选不到）", "取消默认（停用后不能做默认）"] })
  expect(admins).toMatchObject({ type: "指定管理员", details: ["添加管理员：王五（E3001）"] })
  expect(addP).toMatchObject({ type: "新增人员", systemId: null, summary: "新增 王五（E3001）" })
  expect(all.entries.some((e: any) => e.type === "导入" && e.systemId === id && e.details.some((d: string) => d.startsWith("检查结果")))).toBe(true)
  // 筛选和翻页
  const only = (await call("t-platform", `/admin-api/oplog?type=${encodeURIComponent("停用")}`)).body.entries
  expect(only.map((e: any) => e.id)).toEqual([off.id])
  const page = (await call("t-platform", `/admin-api/oplog?limit=1&before=${off.id}`)).body.entries
  expect(page.map((e: any) => e.id)).toEqual([admins.id])
  expect((await call("t-platform", `/admin-api/oplog?system=nope`)).body.entries).toEqual([])
  await call("t-platform", `/admin-api/systems/${id}/listing`, { method: "PATCH", body: JSON.stringify({ enabled: true, admins: ["E1001"] }) })
})

test.skipIf(!existsSync(pkg))("删除设计系统：从列表消失、目录移到 ds-trash、记操作记录，再导入还能用", async () => {
  const id = (await call("t-platform", "/admin-api/systems")).body.systems[0].id as string
  await call("t-platform", `/admin-api/systems/${id}/listing`, { method: "PATCH", body: JSON.stringify({ admins: [] }) })
  expect((await call("t-admin", `/admin-api/systems/${id}`, { method: "DELETE" })).status).toBe(403)
  const del = await call("t-platform", `/admin-api/systems/${id}`, { method: "DELETE" })
  expect(del.status).toBe(200)
  expect(existsSync(del.body.trash)).toBe(true)
  expect(existsSync(path.join(tmp, "data", "ds-store", id))).toBe(false)
  expect((await call("t-platform", "/admin-api/systems")).body.systems.find((s: any) => s.id === id)).toBeUndefined()
  expect((await call("t-platform", "/api/list")).body.systems.find((s: any) => s.id === id)).toBeUndefined()
  expect((await call("t-platform", `/admin-api/systems/${id}`, { method: "DELETE" })).status).toBe(404)
  const log = (await call("t-platform", "/admin-api/oplog?limit=1")).body.entries[0]
  expect(log).toMatchObject({ type: "删除设计系统", systemId: id })
  expect(log.details).toContain(`标识：${id}`)
  expect((await call("t-platform", "/admin-api/import?confirm=1", { method: "POST", body: JSON.stringify({ path: pkg }) })).status).toBe(200)
  expect((await call("t-platform", "/admin-api/systems")).body.systems.map((s: any) => s.id)).toContain(id)
}, 300_000)
