// 后台服务的权限与流程测试：临时数据目录 + 测试用工号（统一登录门户方案：用户字段随查询串传，见 as.ts）。
// 导入用的设计系统包：环境变量 DS_TEST_PACKAGE，默认取交付包里的 ICT 数据；找不到时只跑权限部分。
// 导入、指定管理员走 /admin-api（见 admin-api.test.ts）；这里在启动前直接用工具包导入（test/seed.ts）。
import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { startServer } from "../src/server.ts"
import { as } from "./as.ts"
import { seed } from "./seed.ts"

const here = import.meta.dir
const pkg = process.env.DS_TEST_PACKAGE ?? path.resolve(here, "../../../交付包/3-设计系统数据/ict.dsimport")
const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-server-test-"))
let base = "", stop: () => Promise<void>, seeded = ""

const call = async (tok: string | null, p: string, init: RequestInit = {}) => {
  const r = await fetch(base + as(tok, p), { ...init, headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...((init.headers as Record<string, string>) ?? {}) } })
  const t = await r.text()
  let j: any; try { j = JSON.parse(t) } catch { j = t }
  return { status: r.status, body: j }
}

beforeAll(async () => {
  if (existsSync(pkg)) seeded = await seed(path.join(tmp, "data"), pkg, ["E1001"])
  const s = await startServer({ host: "127.0.0.1", port: 0, auth: true, basePath: "", dataDir: path.join(tmp, "data"), resourcesKit: path.resolve(here, "../resources/design-system-kit"), platformAdmins: ["E9000"], log: { log() {}, warn() {}, error() {} } as never })
  base = `http://127.0.0.1:${s.port}`
  stop = s.stop
}, 300_000)
afterAll(async () => { await stop?.(); rmSync(tmp, { recursive: true, force: true }) })

test("不鉴权：匿名能用公开读接口，没有 401、没有 loginUrl；权限类操作缺 account → 403", async () => {
  expect((await call(null, "/healthz")).status).toBe(200)
  expect((await call(null, "/api/me")).body).toEqual({ employeeId: "", name: "", platformAdmin: false })
  const list = await call(null, "/api/list")
  expect(list.status).toBe(200)
  expect(list.body).not.toHaveProperty("loginUrl")
  expect((await call(null, "/api/mirror")).status).toBe(200)
  expect((await call(null, "/api/admin-skills")).body).toEqual({ items: [] })
  expect((await call(null, "/api/pixso/status")).body).toEqual({ status: "disconnected" })
  expect((await call(null, "/api/pixso/connect", { method: "POST", body: "{}" })).status).toBe(403)
  expect((await call(null, "/admin-api/systems")).status).toBe(403)
  expect((await call("t-member", "/admin-api/systems")).status).toBe(403)
  expect((await call(null, "/api/ws/none/local-draft/base")).status).toBe(403)
  // 工号格式不对按匿名处理
  expect((await fetch(`${base}/api/me?account=${encodeURIComponent("a b;c")}`).then((r) => r.json()))).toMatchObject({ employeeId: "" })
})

test("不再有防跨站标记：写请求不带 x-ds-request 也按 account 判断（这里因设计系统不存在报 404）", async () => {
  expect((await call("t-platform", "/api/ws/none/view", { method: "POST", body: "{}" })).status).toBe(404)
})

test("身份与平台管理员；name 随请求顺手记进名字缓存", async () => {
  expect((await call("t-member", "/api/me")).body).toMatchObject({ employeeId: "E2002", name: "", platformAdmin: false })
  expect((await call("t-platform", "/api/me")).body).toMatchObject({ employeeId: "E9000", name: "平台", platformAdmin: true })
  // 之后不带 name 的请求，名字从缓存里带出
  expect((await fetch(`${base}/api/me?account=E9000`).then((r) => r.json()))).toMatchObject({ employeeId: "E9000", name: "平台" })
})

test.skipIf(!existsSync(pkg))("管理员按工号判断；不在 Octo 里（没有本机草稿）时网站只读", async () => {
  const id = seeded

  const list = (await call("t-admin", "/api/list")).body
  expect(list.systems.find((s: any) => s.id === id).canManage).toBe(true)
  expect((await call("t-member", "/api/list")).body.systems.find((s: any) => s.id === id).canManage).toBe(false)

  // 普通成员拿不到来源（本机草稿的起点）
  expect((await call("t-member", `/api/ws/${id}/local-draft/base`)).status).toBe(403)
  expect((await call("t-admin", `/api/ws/${id}/local-draft/base`)).status).toBe(200)
  const tokens = (await call("t-admin", `/api/ws/${id}/draft`)).body
  expect(tokens).toBeTruthy()

  const g = await call("t-admin", `/api/ws/${id}/state`)
  // 12-09 草稿放本机：不带 x-ds-draft: local 时（浏览器直接打开）管理员也只读
  expect(g.body.canManage).toBe(false)
  // 作者 = 管理员（名单、名字缓存里都没有时名字就是工号）；预览打点每次 +1，带工号的才记，匿名只返回当前数
  expect(g.body.authors).toEqual([{ employeeId: "E1001", name: "E1001", avatar: "" }])
  const v0 = g.body.views as number
  expect((await call("t-member", `/api/ws/${id}/view`, { method: "POST", body: "{}" })).body.views).toBe(v0 + 1)
  expect((await call("t-member", `/api/ws/${id}/view`, { method: "POST", body: "{}" })).body.views).toBe(v0 + 2)
  expect((await call(null, `/api/ws/${id}/view`, { method: "POST", body: "{}" })).body.views).toBe(v0 + 2)
  // 匿名也能看列表和网站
  expect((await call(null, "/api/list")).body.systems.find((s: any) => s.id === id).canManage).toBe(false)
  expect((await fetch(`${base}/ws/${id}/index.html`)).status).toBe(200)
  expect((await call("t-admin", `/api/ws/${id}/state`)).body.views).toBe(v0 + 2)
  expect((await call("t-member", `/api/ws/none/view`, { method: "POST", body: "{}" })).status).toBe(404)
  expect((await call("t-member", "/api/list")).body.systems.find((s: any) => s.id === id).authors[0].employeeId).toBe("E1001")
  // 改动记录里的工号带上名字（导入人 E9000 之前的请求带过 name=平台，记在名字缓存里）；查不到名字的工号原样返回
  expect((await call("t-admin", `/api/ws/${id}/state`)).body.people.E9000).toEqual({ name: "平台", avatar: "" })
  // 本机草稿模式要先上传工作区；没上传时 409
  expect((await call("t-admin", `/api/ws/${id}/state`, { headers: { "x-ds-draft": "local" } })).status).toBe(409)
  expect((await call("t-member", `/api/ws/${id}/state`, { headers: { "x-ds-draft": "local" } })).status).toBe(403)

  // 发布要浏览器渲染检查；普通成员直接 403
  expect((await call("t-member", `/api/ws/${id}/publish`, { method: "POST", body: "{}" })).status).toBe(403)
})
