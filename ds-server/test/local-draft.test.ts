// 12-09 草稿放本机：服务端只是临时工作区。上传本机草稿 → 网站表单改 → 取回 → 整包发布（最后发布的为准）；浏览器直接打开只读。
import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { tokensFileIdentity } from "../src/identity.ts"
import { startServer } from "../src/server.ts"
import { seed } from "./seed.ts"

const here = import.meta.dir
const pkg = process.env.DS_TEST_PACKAGE ?? path.resolve(here, "../../../交付包/3-设计系统数据/ict.dsimport")
const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-server-local-"))
let base = "", stop: () => Promise<void>, id = ""
const H = (tok: string, local = false) => ({ authorization: `Bearer ${tok}`, "x-ds-request": "1", "content-type": "application/json", ...(local ? { "x-ds-draft": "local" } : {}) })
const call = async (tok: string, p: string, init: { method?: string; body?: unknown; local?: boolean } = {}) => {
  const r = await fetch(base + p, { method: init.method ?? (init.body ? "POST" : "GET"), headers: H(tok, init.local), body: init.body ? JSON.stringify(init.body) : undefined })
  return { status: r.status, json: await r.json().catch(() => ({})) as any }
}

beforeAll(async () => {
  if (!existsSync(pkg)) return
  const tokens = path.join(tmp, "tokens.json")
  writeFileSync(tokens, JSON.stringify({ "t-a": "E1001", "t-b": "E1002", "t-member": "E2002" }))
  const data = path.join(tmp, "data")
  id = await seed(data, pkg, ["E1001", "E1002"])
  const kit = await import(pathToFileURL(path.resolve(here, "../resources/design-system-kit/v2/ds-kit-lib.mjs")).href)
  await new kit.Store(path.join(data, "ds-store"), "octo", "E1001", { render: async () => [] }).publish(id, { note: "首发" })
  const s = await startServer({ host: "127.0.0.1", port: 0, dataDir: data, resourcesKit: path.resolve(here, "../resources/design-system-kit"), platformAdmins: [], identify: tokensFileIdentity(tokens), render: async () => [], log: { log() {}, warn() {}, error() {} } as never })
  base = `http://127.0.0.1:${s.port}`
  stop = s.stop
}, 300_000)
afterAll(async () => { await stop?.(); rmSync(tmp, { recursive: true, force: true }) })

test.skipIf(!existsSync(pkg))("本机草稿：取发布版本来源 → 上传 → 网站表单改 → 取回 → 整包发布", async () => {
  // 非管理员拿不到
  expect((await call("t-member", `/api/ws/${id}/local-draft/base`)).status).toBe(403)
  const b = await call("t-a", `/api/ws/${id}/local-draft/base`)
  expect(b.status).toBe(200)
  expect(b.json.baseRelease).toBe("r1")
  expect(Object.keys(b.json.files)).toContain("system.json")
  // 上传（相同内容再传一次：不重建、修订号不变）
  const up = await call("t-a", `/api/ws/${id}/local-draft`, { method: "PUT", body: { files: b.json.files, baseRelease: "r1" } })
  expect(up.status).toBe(200)
  expect(up.json).toMatchObject({ reloaded: true, revision: 0 })
  expect((await call("t-a", `/api/ws/${id}/local-draft`, { method: "PUT", body: { files: b.json.files, baseRelease: "r1" } })).json.reloaded).toBe(false)
  // 路径越界拒绝
  expect((await call("t-a", `/api/ws/${id}/local-draft`, { method: "PUT", body: { files: { ...b.json.files, "../x": "" } } })).status).toBe(400)
  // 本机草稿的网站
  const site = await fetch(`${base}/ws/${id}/local/index.html`, { headers: H("t-a") })
  expect(site.status).toBe(200)
  expect((await fetch(`${base}/ws/${id}/local/data/token.json`, { headers: H("t-a") })).status).toBe(200)
  expect((await fetch(`${base}/ws/${id}/local/index.html`, { headers: H("t-b") })).status).toBe(404) // 别人的工作区看不到
  // 本机模式的状态：能管理、没有未发布修改、版本记录照常
  const st = await call("t-a", `/api/ws/${id}/state`, { local: true })
  expect(st.json).toMatchObject({ canManage: true, unpublished: false, revision: 0 })
  expect(st.json.releases.map((r: any) => r.releaseId)).toEqual(["r1"])
  // 网站表单改一个组件说明
  const draft = await call("t-a", `/api/ws/${id}/draft`, { local: true })
  const cid = Object.keys(draft.json.components)[0]
  const ed = await call("t-a", `/api/ws/${id}/edits`, { method: "PUT", local: true, body: { expectedRevision: 0, components: { [cid]: { docs: { summary: "本机草稿改的说明" } } } } })
  expect(ed.status).toBe(200)
  expect(ed.json.unpublished).toBe(true)
  // 取回：内容变了（网页据此写回本机）
  const back = await call("t-a", `/api/ws/${id}/local-draft`)
  expect(back.json.hash).not.toBe(up.json.hash)
  expect(Object.values(back.json.files).map((x) => Buffer.from(String(x), "base64").toString("utf8")).some((t) => t.includes("本机草稿改的说明"))).toBe(true)
  // 浏览器直接打开（不带 x-ds-draft）：只读
  expect((await call("t-a", `/api/ws/${id}/state`)).json.canManage).toBe(false)
  expect((await call("t-a", `/api/ws/${id}/publish`, { body: { note: "x" } })).status).toBe(403)
  expect((await call("t-a", `/api/ws/${id}/edits`, { method: "PUT", body: { expectedRevision: 0, components: {} } })).status).toBe(403)
  // 网站上点发布（本机模式）
  const pub = await call("t-a", `/api/ws/${id}/publish`, { local: true, body: { note: "改说明" } })
  expect(pub.status).toBe(200)
  expect(pub.json.localDraftReset).toBe(true)
  expect(pub.json.state.releases.map((r: any) => r.releaseId)).toEqual(["r1", "r2"])
  // 工作区换成了刚发布的 r2（网站刷新后照常打开，没有未发布修改）
  expect((await fetch(`${base}/ws/${id}/local/index.html`, { headers: H("t-a") })).status).toBe(200)
  expect((await call("t-a", `/api/ws/${id}/state`, { local: true })).json).toMatchObject({ unpublished: false, version: expect.any(String) })
  expect((await call("t-a", `/api/ws/${id}/local-draft`)).json.baseRelease).toBe("r2")
  // 另一位管理员拿自己的本机草稿（基于 r1）整包发布：覆盖（最后发布的为准）
  const p2 = await call("t-b", `/api/ws/${id}/local-draft/publish`, { body: { files: b.json.files, baseRelease: "r1", note: "B 发布" } })
  expect(p2.status).toBe(200)
  expect(p2.json.state.releases.map((r: any) => r.releaseId)).toEqual(["r1", "r2", "r3"])
  const now = await call("t-a", `/api/ws/${id}/local-draft/base`)
  expect(now.json.baseRelease).toBe("r3")
  expect(Object.values(now.json.files).map((x) => Buffer.from(String(x), "base64").toString("utf8")).some((t) => t.includes("本机草稿改的说明"))).toBe(false)
}, 240_000)
