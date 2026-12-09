// 后台服务的权限与流程测试：临时数据目录 + 测试用工号令牌。
// 导入用的设计系统包：环境变量 DS_TEST_PACKAGE，默认取交付包里的 ICT 数据；找不到时只跑鉴权部分。
// 导入、指定管理员走 /admin-api（见 admin-api.test.ts）；这里在启动前直接用工具包导入（test/seed.ts）。
import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { tokensFileIdentity, tokensFileProfiles } from "../src/identity.ts"
import { startServer } from "../src/server.ts"
import { seed } from "./seed.ts"

const here = import.meta.dir
const pkg = process.env.DS_TEST_PACKAGE ?? path.resolve(here, "../../../交付包/3-设计系统数据/ict.dsimport")
const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-server-test-"))
let base = "", stop: () => Promise<void>, seeded = ""

const call = async (tok: string | null, p: string, init: RequestInit = {}) => {
  const r = await fetch(base + p, { ...init, headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(init.body ? { "content-type": "application/json" } : {}), ...((init.headers as Record<string, string>) ?? {}) } })
  const t = await r.text()
  let j: any; try { j = JSON.parse(t) } catch { j = t }
  return { status: r.status, body: j }
}

beforeAll(async () => {
  const tokens = path.join(tmp, "tokens.json")
  writeFileSync(tokens, JSON.stringify({ "t-admin": "E1001", "t-member": "E2002", "t-platform": { employeeId: "E9000", name: "平台" } }))
  if (existsSync(pkg)) seeded = await seed(path.join(tmp, "data"), pkg, ["E1001"])
  const s = await startServer({ host: "127.0.0.1", port: 0, dataDir: path.join(tmp, "data"), resourcesKit: path.resolve(here, "../resources/design-system-kit"), platformAdmins: ["E9000"], identify: tokensFileIdentity(tokens), profiles: tokensFileProfiles(tokens), log: { log() {}, warn() {}, error() {} } as never })
  base = `http://127.0.0.1:${s.port}`
  stop = s.stop
}, 300_000)
afterAll(async () => { await stop?.(); rmSync(tmp, { recursive: true, force: true }) })

test("没登录 401，健康检查不需要登录", async () => {
  expect((await call(null, "/healthz")).status).toBe(200)
  expect((await call(null, "/api/me")).status).toBe(401)
  expect((await call("bad", "/api/list")).status).toBe(401)
})

test("未登录时带回单点登录页地址（配置了才带），管理台据此跳转", async () => {
  expect((await call(null, "/api/list")).body.loginUrl).toBeUndefined()
  const tokens = path.join(tmp, "tokens.json")
  const s = await startServer({ host: "127.0.0.1", port: 0, dataDir: path.join(tmp, "data-login"), resourcesKit: path.resolve(here, "../resources/design-system-kit"), platformAdmins: ["E9000"], identify: tokensFileIdentity(tokens), loginUrl: "https://sso.example.intra/login?service={return}", log: { log() {}, warn() {}, error() {} } as never })
  try {
    const r = await fetch(`http://127.0.0.1:${s.port}/api/list`)
    expect(r.status).toBe(401)
    expect(await r.json()).toMatchObject({ error: "未登录或登录已过期", loginUrl: "https://sso.example.intra/login?service={return}" })
    const ok = await fetch(`http://127.0.0.1:${s.port}/api/me`, { headers: { authorization: "Bearer t-member" } })
    expect(await ok.json()).not.toHaveProperty("loginUrl")
  } finally {
    await s.stop()
  }
})

test("Cookie 登录的写操作必须带防跨站标记；带 Authorization 的不需要", async () => {
  const cookieIdentify = async (req: any) => (String(req.headers.cookie ?? "").includes("sso=platform") ? { employeeId: "E9000" } : null)
  const s = await startServer({ host: "127.0.0.1", port: 0, dataDir: path.join(tmp, "data-csrf"), resourcesKit: path.resolve(here, "../resources/design-system-kit"), platformAdmins: ["E9000"], identify: cookieIdentify, log: { log() {}, warn() {}, error() {} } as never })
  const u = `http://127.0.0.1:${s.port}`
  try {
    // 模拟别的网站的隐藏表单：浏览器自动带 Cookie，但带不了自定义头
    const forged = await fetch(`${u}/api/ws/none/publish`, { method: "POST", headers: { cookie: "sso=platform", "content-type": "text/plain" }, body: "x" })
    expect(forged.status).toBe(403)
    expect((await forged.json()).error).toContain("防跨站")
    // 读操作不受影响
    expect((await fetch(`${u}/api/list`, { headers: { cookie: "sso=platform" } })).status).toBe(200)
    // 网页自己发的写请求带标记：过了这一关（这里因为设计系统不存在而报别的错，不是 403）
    const own = await fetch(`${u}/api/ws/none/view`, { method: "POST", headers: { cookie: "sso=platform", "x-ds-request": "1", "content-type": "application/json" }, body: "{}" })
    expect(own.status).toBe(404)
  } finally {
    await s.stop()
  }
  // 桌面端（Authorization）照常
  const desk = await call("t-platform", "/api/ws/none/view", { method: "POST", body: "{}" })
  expect(String(desk.body?.error ?? "")).not.toContain("防跨站")
})

test("身份与平台管理员", async () => {
  expect((await call("t-member", "/api/me")).body).toMatchObject({ employeeId: "E2002", platformAdmin: false })
  expect((await call("t-platform", "/api/me")).body).toMatchObject({ employeeId: "E9000", platformAdmin: true })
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
  // 作者 = 管理员（没配权限平台时名字就是工号）；预览打点每次 +1，任何登录用户都能记
  expect(g.body.authors).toEqual([{ employeeId: "E1001", name: "E1001", avatar: "" }])
  const v0 = g.body.views as number
  expect((await call("t-member", `/api/ws/${id}/view`, { method: "POST", body: "{}" })).body.views).toBe(v0 + 1)
  expect((await call("t-member", `/api/ws/${id}/view`, { method: "POST", body: "{}" })).body.views).toBe(v0 + 2)
  expect((await call("t-admin", `/api/ws/${id}/state`)).body.views).toBe(v0 + 2)
  expect((await call("t-member", `/api/ws/none/view`, { method: "POST", body: "{}" })).status).toBe(404)
  expect((await call("t-member", "/api/list")).body.systems.find((s: any) => s.id === id).authors[0].employeeId).toBe("E1001")
  // 改动记录里的工号带上名字（导入人 E9000 在 tokens 里叫「平台」）；查不到名字的工号原样返回
  expect((await call("t-admin", `/api/ws/${id}/state`)).body.people.E9000).toEqual({ name: "平台", avatar: "" })
  // 本机草稿模式要先上传工作区；没上传时 409
  expect((await call("t-admin", `/api/ws/${id}/state`, { headers: { "x-ds-draft": "local" } })).status).toBe(409)
  expect((await call("t-member", `/api/ws/${id}/state`, { headers: { "x-ds-draft": "local" } })).status).toBe(403)

  // 发布要浏览器渲染检查；普通成员直接 403
  expect((await call("t-member", `/api/ws/${id}/publish`, { method: "POST", body: "{}" })).status).toBe(403)
})
