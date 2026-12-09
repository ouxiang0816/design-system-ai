// 管理台接口 /admin-api/* 的权限与流程测试（12-09 从 ds-admin-server 合并到 ds-server；不接 MySQL）：临时数据目录 + 测试用工号令牌。
// 导入用的设计系统包：环境变量 DS_TEST_PACKAGE，默认取交付包里的 ICT 数据；找不到时只跑鉴权部分。
import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { startServer } from "../src/server.ts"
import { tokensFileIdentity } from "../src/identity.ts"

const here = import.meta.dir
const pkg = process.env.DS_TEST_PACKAGE ?? path.resolve(here, "../../../交付包/3-设计系统数据/ict.dsimport")
const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-admin-test-"))
const tokens = path.join(tmp, "tokens.json")
const silent = { log() {}, warn() {}, error() {} }
const kitDir = path.resolve(here, "../resources/design-system-kit")
let base = "", stop: () => Promise<void>

const call = async (tok: string | null, p: string, init: RequestInit = {}) => {
  const r = await fetch(base + p, { ...init, headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(typeof init.body === "string" ? { "content-type": "application/json" } : {}), ...(init.headers as Record<string, string>) } })
  const t = await r.text()
  let j: any; try { j = JSON.parse(t) } catch { j = t }
  return { status: r.status, body: j, type: r.headers.get("content-type") }
}

beforeAll(async () => {
  writeFileSync(tokens, JSON.stringify({ "t-admin": "E1001", "t-platform": { employeeId: "E9000", name: "平台" } }))
  const s = await startServer({ host: "127.0.0.1", port: 0, dataDir: path.join(tmp, "data"), resourcesKit: kitDir, platformAdmins: ["E9000"], identify: tokensFileIdentity(tokens), loginUrl: "https://sso.example.intra/login?service={return}", log: silent })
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

test("没登录 401 并带回单点登录页；不是平台管理员 403", async () => {
  const r = await call(null, "/admin-api/systems")
  expect(r.status).toBe(401)
  expect(r.body).toMatchObject({ error: "未登录或登录已过期", loginUrl: "https://sso.example.intra/login?service={return}" })
  expect((await call("bad", "/admin-api/systems")).status).toBe(401)
  expect((await call("t-admin", "/admin-api/systems")).status).toBe(403)
  expect((await call("t-platform", "/admin-api/systems")).body).toMatchObject({ ok: true, systems: [] })
})

test("Cookie 登录的写操作必须带防跨站标记", async () => {
  const s = await startServer({ host: "127.0.0.1", port: 0, dataDir: path.join(tmp, "data-csrf"), resourcesKit: kitDir, platformAdmins: ["E9000"], identify: async (req) => (String(req.headers.cookie ?? "").includes("sso=platform") ? { employeeId: "E9000" } : null), log: silent })
  const u = `http://127.0.0.1:${s.port}`
  try {
    const forged = await fetch(`${u}/admin-api/import?confirm=1`, { method: "POST", headers: { cookie: "sso=platform", "content-type": "text/plain" }, body: "x" })
    expect(forged.status).toBe(403)
    expect((await forged.json()).error).toContain("防跨站")
    expect((await fetch(`${u}/admin-api/systems`, { headers: { cookie: "sso=platform" } })).status).toBe(200)
    const own = await fetch(`${u}/admin-api/systems/none/listing`, { method: "PATCH", headers: { cookie: "sso=platform", "x-ds-request": "1", "content-type": "application/json" }, body: "{}" })
    expect(own.status).not.toBe(403)
  } finally { await s.stop() }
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

  expect(Object.keys((await call("t-platform", `/admin-api/systems/${id}/source/tokens`)).body.content.tokens).length).toBeGreaterThan(0)
}, 300_000)
