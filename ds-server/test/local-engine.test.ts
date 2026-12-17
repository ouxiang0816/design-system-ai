// 12-11 编辑期间只碰本机文件：下载编辑数据包 → 本机引擎出网站和预览 → 表单改写回 files/ → 外部（Agent）改 files/ 后修订号变 → 发布才和后台通信
import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { as } from "./as.ts"
import { startServer } from "../src/server.ts"
import { LocalEngine, serve } from "../src/local-engine.ts"
import { loadKit } from "../src/design-system-store.ts"
import { seed } from "./seed.ts"

const here = import.meta.dir
const pkg = process.env.DS_TEST_PACKAGE ?? path.resolve(here, "../../../交付包/3-设计系统数据/ict.dsimport")
const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-engine-"))
const kitDir = path.resolve(here, "../resources/design-system-kit/v2")
let base = "", stop: () => Promise<void>, id = ""

beforeAll(async () => {
  if (!existsSync(pkg)) return
  const data = path.join(tmp, "data")
  id = await seed(data, pkg, ["E1001"])
  const kit = await import(pathToFileURL(path.join(kitDir, "ds-kit-lib.mjs")).href)
  await new kit.Store(path.join(data, "ds-store"), "octo", "E1001", { render: async () => [] }).publish(id, { note: "首发" })
  const s = await startServer({ host: "127.0.0.1", port: 0, auth: true, basePath: "", dataDir: data, resourcesKit: path.resolve(here, "../resources/design-system-kit"), platformAdmins: [], render: async () => [], log: { log() {}, warn() {}, error() {} } as never })
  base = `http://127.0.0.1:${s.port}`
  stop = s.stop
}, 300_000)
afterAll(async () => { await stop?.(); rmSync(tmp, { recursive: true, force: true }) })

test.skipIf(!existsSync(pkg))("编辑数据包 + 本机引擎：页面、预览、表单编辑写回、外部修改、发布", async () => {
  expect((await fetch(base + as("t-member", `/api/ws/${id}/edit-package`))).status).toBe(403)
  const p = await (await fetch(base + as("t-a", `/api/ws/${id}/edit-package`))).json() as any
  expect(p.meta).toMatchObject({ id, baseRelease: "r1" })
  // 站点外壳版本：同一份后台每次一样（已有草稿时编辑页靠它判断要不要换外壳）
  expect(p.meta.shell).toMatch(/^[a-f0-9]{64}$/)
  const p2 = await (await fetch(base + as("t-a", `/api/ws/${id}/edit-package`))).json() as any
  expect(p2.meta.shell).toBe(p.meta.shell)
  expect(Object.keys(p.assets)).toEqual(expect.arrayContaining(["edit.html", "preview.html", "engine/ds-local.mjs", "engine/ds-kit-lib.mjs", "engine/schema/component.schema.json"]))
  // 像 Octo 一样写到会话目录：files/、meta.json、其余文件
  const dir = path.join(tmp, "session", `ds-draft-${id}`)
  for (const [rel, b64] of [...Object.entries(p.files).map(([k, v]) => [`files/${k}`, v]), ...Object.entries(p.assets)] as [string, string][]) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    writeFileSync(path.join(dir, rel), Buffer.from(b64, "base64"))
  }
  writeFileSync(path.join(dir, "meta.json"), JSON.stringify(p.meta))
  const eng = new LocalEngine(dir, await loadKit(path.join(dir, "engine")))
  const s = await serve(eng, { server: base })
  const L = `http://127.0.0.1:${s.port}`
  const q = "?account=E1001"
  const get = async (u: string) => (await fetch(L + u + (u.includes("?") ? "" : q))).json() as any
  try {
    // 组件库取数脚本不在草稿目录里：本机服务转给后台取（内网在后台替换后本机马上用新的）
    const fs = await fetch(`${L}/fetch-subscribe.js`)
    expect(fs.status).toBe(200)
    expect(fs.headers.get("content-type")).toContain("javascript")
    expect(await fs.text()).toContain("export async function fetchSubscribedLibraries")
    // 页面和预览数据都在本机
    expect((await fetch(`${L}/ws/${id}/local/E1001/index.html`)).status).toBe(200)
    expect((await fetch(`${L}/ws/${id}/local/E1001/data/token.json`)).status).toBe(200)
    // 状态：本机修订号 + 后台的版本记录
    const st = await get(`/api/ws/${id}/state`)
    expect(st).toMatchObject({ canManage: true, unpublished: false, revision: 0 })
    expect(st.releases.map((r: any) => r.releaseId)).toEqual(["r1"])
    // 表单改说明 → 写回会话目录的 files/
    const draft = await get(`/api/ws/${id}/draft`)
    const cid = Object.keys(draft.components)[0]
    const ed = await fetch(`${L}/api/ws/${id}/edits${q}`, { method: "PUT", headers: { "content-type": "application/json", "x-ds-draft": "local" }, body: JSON.stringify({ expectedRevision: 0, components: { [cid]: { docs: { summary: "本机改的说明" } } } }) })
    expect(ed.status).toBe(200)
    expect((await ed.json() as any).unpublished).toBe(true)
    const comp = (await import("node:child_process")).execSync(`grep -rl "本机改的说明" "${path.join(dir, "files")}"`).toString().trim()
    expect(comp).not.toBe("")
    // Agent 直接改了 files/ → 修订号变（网站据此刷新）
    const rev = (await get(`/api/ws/${id}/state`)).revision
    const sys = path.join(dir, "files", "system.json")
    const j = JSON.parse(readFileSync(sys, "utf8"))
    writeFileSync(sys, JSON.stringify({ ...j, name: `${j.name}（Agent 改）` }, null, 2))
    expect((await get(`/api/ws/${id}/state`)).revision).toBe(rev + 1)
    // 发布：整包交给后台
    const pub = await fetch(`${L}/api/ws/${id}/publish${q}`, { method: "POST", headers: { "content-type": "application/json", "x-ds-draft": "local" }, body: JSON.stringify({ note: "本机发布" }) })
    const pj = await pub.json() as any
    expect([pub.status, pj.error]).toEqual([200, undefined])
    expect(pj.state.releases.map((r: any) => r.releaseId)).toEqual(["r1", "r2"])
    expect(pj.state.unpublished).toBe(false)
    expect(JSON.parse(readFileSync(path.join(dir, "meta.json"), "utf8")).baseRelease).toBe("r2")
    // Agent 的检查命令
    expect((await eng.check()).ok).toBe(true)
  } finally {
    await s.close()
  }
}, 300_000)
