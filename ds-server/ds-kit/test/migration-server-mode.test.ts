// 内网迁移：按工号的权限、提案对比、管理工具远程模式
import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs"
import { createServer } from "node:http"
import os from "node:os"
import path from "node:path"
import { Store, canManageUser, isPlatformAdminUser, diffPaths } from "../src/store/index.ts"
import { createTools } from "../src/mcp/server.ts"
import type { Issue } from "../src/core/index.ts"

const roots: string[] = []
afterAll(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })))
const passed = async (): Promise<Issue[]> => []
async function setup() {
  const root = mkdtempSync(path.join(os.tmpdir(), "dskit-migr-"))
  roots.push(root)
  await new Store(root, "admin").importSource("gts", path.join(import.meta.dir, "fixtures/gts/source"))
  return { root, store: new Store(root, "octo", "E1001", { render: passed }) }
}
function setAdmins(root: string, admins: string[]) {
  const f = path.join(root, "registry.json")
  const reg = JSON.parse(readFileSync(f, "utf8"))
  reg.systems.gts.admins = admins
  writeFileSync(f, JSON.stringify(reg))
}

test("按工号判断：默认拒绝，设计系统管理员只管自己的，平台管理员管全部", async () => {
  const { root } = await setup()
  expect(canManageUser(root, undefined, "gts")).toBe(false)
  expect(canManageUser(root, "E1001", "gts")).toBe(false) // admins 为空
  setAdmins(root, ["E1001"])
  expect(canManageUser(root, "E1001", "gts")).toBe(true)
  expect(canManageUser(root, "E2002", "gts")).toBe(false)
  expect(canManageUser(root, "E1001", "ict")).toBe(false)
  expect(canManageUser(root, "E9000", "ict", ["E9000"])).toBe(true)
  expect(canManageUser(root, "E9000", undefined, (id) => id === "E9000")).toBe(true)
  expect(isPlatformAdminUser("E1001", ["E9000"])).toBe(false)
  expect(canManageUser(path.join(root, "不存在"), "E1001", "gts")).toBe(false)
})

test("提案对比：字段差异、提交人是工号、提交后被改过标为过期", async () => {
  const { store: s } = await setup()
  const token = s.getSource("gts", "tokens").content.tokens["radius-size-normal"]
  const r = await s.propose("gts", { kind: "token", key: "radius-size-normal", content: { ...token, $value: "6px" }, summary: "圆角 6px" })
  expect(r.queued).toBe(true)
  const d = s.pendingDiff("gts", r.pendingId!)
  expect(d.by).toBe("E1001")
  expect(d.isNew).toBe(false)
  expect(d.stale).toBe(false)
  expect(d.changes).toEqual([{ path: "$value", before: token.$value, after: "6px" }])
  const t = s.getSource("gts", "tokens")
  t.content.tokens["radius-size-normal"].$value = "8px"
  await s.putSource("gts", "tokens", undefined, t.content, t.revision)
  expect(s.pendingDiff("gts", r.pendingId!).stale).toBe(true)
  expect(diffPaths({ a: 1 }, { a: 1 })).toEqual([])
})

test("管理工具远程模式：不碰本地仓库，转发到后台，后台拒绝时如实返回", async () => {
  const { root } = await setup()
  const seen: { method: string; url: string; token: string; body: string }[] = []
  const srv = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    seen.push({ method: req.method!, url: req.url!, token: String(req.headers["x-dsm-token"]), body: Buffer.concat(chunks).toString() })
    res.setHeader("content-type", "application/json")
    if (req.url!.includes("/propose")) { res.statusCode = 403; return res.end(JSON.stringify({ error: "只有设计系统管理员能编辑" })) }
    if (req.url!.includes("/source")) return res.end(JSON.stringify({ revision: 7, content: { $type: "dimension", $value: "4px" } }))
    return res.end(JSON.stringify({ ok: true, errors: [], warnings: [] }))
  })
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()))
  const port = (srv.address() as { port: number }).port
  Object.assign(process.env, { DS_ADMIN_REMOTE: "1", DS_DSM_URL: `http://127.0.0.1:${port}`, DS_DSM_TOKEN: "local-token" })
  try {
    const tools = createTools(root)
    const run = (name: string, a: Record<string, unknown>) => tools.find((t) => t.name === name)!.run(a)
    const before = readFileSync(path.join(root, "gts", "draft.json"), "utf8")
    expect(await run("ds_get_source", { system: "harmony", kind: "token", key: "radius-size-normal" })).toContain('"revision": 7')
    expect(await run("ds_validate", { system: "gts", kind: "token", key: "x", content: { $type: "color", $value: "{color-brand}" } })).toContain("通过")
    let err = ""
    try { await run("ds_propose", { system: "gts", kind: "token", key: "x", content: { $type: "color" }, summary: "s" }) } catch (e) { err = `${(e as { code: string }).code}` }
    expect(err).toBe("FORBIDDEN")
    expect(seen.map((x) => `${x.method} ${x.url.split("?")[0]}`)).toEqual(["GET /api/ws/harmony/admin/source", "POST /api/ws/gts/admin/validate", "POST /api/ws/gts/admin/propose"])
    expect(seen.every((x) => x.token === "local-token")).toBe(true)
    expect(readFileSync(path.join(root, "gts", "draft.json"), "utf8")).toBe(before) // 本地仓库没被写
  } finally {
    delete process.env.DS_ADMIN_REMOTE; delete process.env.DS_DSM_URL; delete process.env.DS_DSM_TOKEN
    srv.close()
  }
})
