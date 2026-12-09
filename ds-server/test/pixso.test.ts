// 12-09：Pixso 授权、组件关联、导入设计稿搬到后台。用假的 Pixso（替换网络请求）走一遍。
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { tokensFileIdentity } from "../src/identity.ts"
import { startServer } from "../src/server.ts"

const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-server-pixso-"))
let base = "", stop: () => Promise<void>
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("fake")])
const calls: Array<{ name: string; args: any }> = []

async function fakePixso(input: string | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input))
  const json = (v: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json", ...headers } })
  if (url.pathname === "/.well-known/oauth-authorization-server")
    return json({ authorization_endpoint: "http://pixso.test/oauth/authorize", token_endpoint: "http://pixso.test/oauth/token", registration_endpoint: "http://pixso.test/oauth/register" })
  if (url.pathname === "/oauth/register") return json({ client_id: "c1" })
  if (url.pathname === "/oauth/token") {
    const p = new URLSearchParams(String(init?.body))
    if (p.get("code") !== "good" || !p.get("code_verifier")) return json({ error: "bad" }, 400)
    return json({ access_token: "at", refresh_token: "rt", expires_in: 3600 })
  }
  if (url.pathname === "/mcp") {
    if ((init?.headers as Record<string, string>).authorization !== "Bearer at") return json({}, 401)
    const msg = JSON.parse(String(init?.body))
    if (!("id" in msg)) return new Response(null, { status: 202 })
    if (msg.method === "initialize") return json({ jsonrpc: "2.0", id: msg.id, result: {} }, 200, { "mcp-session-id": "s1" })
    const { name, arguments: args } = msg.params
    calls.push({ name, args })
    const text = (t: unknown) => json({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: typeof t === "string" ? t : JSON.stringify(t) }] } })
    if (name === "code_to_design") return text("created frame 10:1")
    if (name === "eval_script" && String(args.script).includes("getNodeByIdAsync(\"2:820\")"))
      return text({ fileKey: "FK1", documentName: "组件库", node: { id: "2:820", name: "Button", type: "COMPONENT_SET", key: "k1", width: 80, height: 32, children: [{ id: "2:821", name: "type=primary", key: "k2" }] }, image: PNG.toString("base64") })
    if (name === "eval_script") return text({ created: [], results: [{ slot: "dsm-slot-1", status: "instance", mainName: "type=primary" }] })
  }
  return json({}, 404)
}

beforeAll(async () => {
  const tokens = path.join(tmp, "tokens.json")
  writeFileSync(tokens, JSON.stringify({ "t-admin": "E9000", "t-member": "E2002" }))
  const s = await startServer({ host: "127.0.0.1", port: 0, dataDir: path.join(tmp, "data"), resourcesKit: path.resolve(import.meta.dir, "../resources/design-system-kit"), platformAdmins: ["E9000"], identify: tokensFileIdentity(tokens), pixsoUrl: "http://pixso.test", pixsoHosts: "^pixso\\.test$", pixsoFetch: fakePixso, log: { log() {}, warn() {}, error() {} } as never })
  base = `http://127.0.0.1:${s.port}`
  stop = s.stop
}, 60_000)
afterAll(async () => { await stop?.(); rmSync(tmp, { recursive: true, force: true }) })

const call = async (tok: string, p: string, body?: unknown) => {
  const r = await fetch(base + p, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, json: (await r.json().catch(() => ({}))) as any }
}

test("每人授权：连接 → 浏览器回调（按 state 认人）→ 已连接；别人仍未连接", async () => {
  expect((await call("t-admin", "/api/pixso/status")).json.status).toBe("disconnected")
  const c = await call("t-admin", "/api/pixso/connect", {})
  expect(c.status).toBe(200)
  const auth = new URL(c.json.authorizeUrl)
  expect(auth.origin).toBe("http://pixso.test")
  expect(auth.searchParams.get("redirect_uri")).toBe(`${base}/pixso/oauth/callback`)
  expect(auth.searchParams.get("code_challenge_method")).toBe("S256")
  const state = auth.searchParams.get("state")!
  // 状态不对：失败
  expect((await fetch(`${base}/pixso/oauth/callback?code=good&state=wrong`)).status).toBe(400)
  const cb = await fetch(`${base}/pixso/oauth/callback?code=good&state=${encodeURIComponent(state)}`)
  expect(cb.status).toBe(200)
  expect(await cb.text()).toContain("Pixso 已连接")
  // 同一个 state 不能再用
  expect((await fetch(`${base}/pixso/oauth/callback?code=good&state=${encodeURIComponent(state)}`)).status).toBe(400)
  expect((await call("t-admin", "/api/pixso/status")).json.status).toBe("connected")
  expect((await call("t-member", "/api/pixso/status")).json.status).toBe("disconnected")
})

test("关联：读组件得到名称、变体和预览图；普通成员不能关联；链接域名不对拒绝", async () => {
  const r = await call("t-admin", "/api/pixso/resolve", { url: "http://pixso.test/app/design/FK1?item-id=2:820" })
  expect(r.status).toBe(200)
  expect(r.json.mapping).toMatchObject({ fileKey: "FK1", nodeId: "2:820", designName: "Button", library: "组件库", nodeType: "COMPONENT_SET", variantCount: 1 })
  const img = await fetch(base + r.json.mapping.previewUrl, { headers: { authorization: "Bearer t-member" } })
  expect(img.status).toBe(200)
  expect(Buffer.from(await img.arrayBuffer()).equals(PNG)).toBe(true)
  expect((await call("t-member", "/api/pixso/resolve", { url: "http://pixso.test/app/design/FK1?item-id=2:820" })).status).toBe(403)
  expect((await call("t-admin", "/api/pixso/resolve", { url: "https://evil.example/app/design/FK1?item-id=2:820" })).status).toBe(400)
})

test("导入：带关联的元素编号后转设计稿，再替换成组件实例；没连接的人要先连接", async () => {
  const html = `<!doctype html><html><body><button class="gts-btn gts-primary" data-pixso-node-id="2:820" data-pixso-file-key="FK1">确定</button></body></html>`
  const r = await call("t-admin", "/api/pixso/import", { html, targetUrl: "http://pixso.test/app/design/TARGET" })
  expect(r.status).toBe(200)
  expect(r.json.steps.join("\n")).toContain("已替换为组件实例：1 / 1")
  expect(r.json.fileUrl).toBe("http://pixso.test/app/design/TARGET")
  const c2d = calls.find((c) => c.name === "code_to_design")!
  expect(c2d.args.file_key).toBe("TARGET")
  expect(c2d.args.htmlStr).toContain('id="dsm-slot-1"')
  const m = await call("t-member", "/api/pixso/import", { html, targetUrl: "http://pixso.test/app/design/TARGET" })
  expect(m.status).toBe(409) // 不用 401：401 表示平台登录过期，网页会跳去登录
  expect(m.json.error).toContain("连接 Pixso")
})
