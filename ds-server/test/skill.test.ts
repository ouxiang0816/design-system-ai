// 12-09 解耦方案 v3：列表带 Skill 名和 Skill 包地址；Skill 包按发布版本下载。
import { afterAll, beforeAll, expect, test } from "bun:test"
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { tokensFileIdentity } from "../src/identity.ts"
import { startServer } from "../src/server.ts"
import { seed } from "./seed.ts"

const here = import.meta.dir
const pkg = process.env.DS_TEST_PACKAGE ?? path.resolve(here, "../../../交付包/3-设计系统数据/ict.dsimport")
const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-server-skill-"))
let base = "", stop: () => Promise<void>, id = ""
const get = (tok: string, p: string) => fetch(base + p, { headers: { authorization: `Bearer ${tok}` } })

beforeAll(async () => {
  if (!existsSync(pkg)) return
  const tokens = path.join(tmp, "tokens.json")
  writeFileSync(tokens, JSON.stringify({ "t-admin": "E1001", "t-member": "E2002" }))
  const data = path.join(tmp, "data")
  id = await seed(data, pkg, ["E1001"])
  // 发布要浏览器渲染检查：这里跳过渲染，直接用工具包发布一个版本
  const kit = await import(pathToFileURL(path.resolve(here, "../resources/design-system-kit/v2/ds-kit-lib.mjs")).href)
  await new kit.Store(path.join(data, "ds-store"), "octo", "E1001", { render: async () => [] }).publish(id, { note: "测试发布" })
  const s = await startServer({ host: "127.0.0.1", port: 0, dataDir: data, resourcesKit: path.resolve(here, "../resources/design-system-kit"), platformAdmins: [], identify: tokensFileIdentity(tokens), log: { log() {}, warn() {}, error() {} } as never })
  base = `http://127.0.0.1:${s.port}`
  stop = s.stop
}, 300_000)
afterAll(async () => { await stop?.(); rmSync(tmp, { recursive: true, force: true }) })

test.skipIf(!existsSync(pkg))("列表带 skillName、skillZipUrl；按地址下载的 zip 解开是 design-system-<id>/SKILL.md", async () => {
  const list = await (await get("t-member", "/api/list")).json()
  const row = list.systems.find((s: any) => s.id === id)
  expect(row.skillName).toBe(`design-system-${id}`)
  expect(row.skillZipUrl).toBe(`/api/ws/${id}/releases/r1/skill.zip`)
  const r = await get("t-member", row.skillZipUrl)
  expect(r.status).toBe(200)
  expect(r.headers.get("content-type")).toBe("application/zip")
  expect(r.headers.get("cache-control")).toContain("immutable")
  const zip = path.join(tmp, "s.zip")
  writeFileSync(zip, Buffer.from(await r.arrayBuffer()))
  const out = path.join(tmp, "unz")
  expect(spawnSync("unzip", ["-q", zip, "-d", out]).status).toBe(0)
  expect(readFileSync(path.join(out, `design-system-${id}`, "SKILL.md"), "utf8")).toContain(`name: design-system-${id}`)
  // current 也能下，不缓存
  const cur = await get("t-member", `/api/ws/${id}/releases/current/skill.zip`)
  expect(cur.status).toBe(200)
  expect(cur.headers.get("cache-control")).toBe("no-store")
  expect((await get("t-member", `/api/ws/${id}/releases/r9/skill.zip`)).status).toBe(404)
  expect((await get("t-member", `/api/ws/none/releases/r1/skill.zip`)).status).toBe(404)
  // 镜像接口里的 Skill 名也是新的
  expect((await (await get("t-member", "/api/mirror")).json()).systems.find((s: any) => s.id === id).skillName).toBe(`design-system-${id}`)
}, 60_000)

test.skipIf(!existsSync(pkg))("设计系统网站在 iframe 里打开：地址里的 ds_token 认身份并种 Cookie，网站里的预览靠 Cookie", async () => {
  expect((await fetch(`${base}/ws/${id}/index.html`)).status).toBe(401)
  const r = await fetch(`${base}/ws/${id}/index.html?ds_token=t-member`)
  expect(r.status).toBe(200)
  const cookie = (r.headers.get("set-cookie") ?? "").split(";")[0]
  expect(cookie).toBe("ds_site_token=t-member")
  expect((await fetch(`${base}/ws/${id}/data/token.json`, { headers: { cookie } })).status).toBe(200)
  // Cookie 只管网站：接口照样要 Authorization
  expect((await fetch(`${base}/api/list`, { headers: { cookie } })).status).toBe(401)
}, 120_000)

test.skipIf(!existsSync(pkg))("管理 Skill：只列给管理员；zip 里带服务地址；脚本用 OCTO_USER_TOKEN 读草稿、校验、提交到待确认", async () => {
  expect((await (await get("t-member", "/api/admin-skills")).json()).items).toEqual([])
  expect((await get("t-member", "/api/admin-skills/design-system-admin.zip")).status).toBe(403)
  const { items } = await (await get("t-admin", "/api/admin-skills")).json()
  expect(items).toHaveLength(1)
  expect(items[0].skillName).toBe("design-system-admin")
  expect(items[0].skillZipUrl).toMatch(/^\/api\/admin-skills\/design-system-admin\.zip\?v=[a-f0-9]{16}$/)
  const r = await get("t-admin", items[0].skillZipUrl)
  expect(r.status).toBe(200)
  const zip = path.join(tmp, "admin.zip")
  writeFileSync(zip, Buffer.from(await r.arrayBuffer()))
  const out = path.join(tmp, "admin-unz")
  expect(spawnSync("unzip", ["-q", zip, "-d", out]).status).toBe(0)
  const dir = path.join(out, "design-system-admin")
  expect(readFileSync(path.join(dir, "SKILL.md"), "utf8")).toContain("name: design-system-admin")
  expect(JSON.parse(readFileSync(path.join(dir, "config.json"), "utf8")).server).toBe(base)

  const cfgHome = path.join(tmp, "xdg")
  // 服务在本进程里：子进程要异步跑，不能用 spawnSync 卡住事件循环
  const run = (tok: string, ...args: string[]) => new Promise<{ status: number | null; stdout: string; stderr: string }>((done) => {
    const p = spawn("node", [path.join(dir, "scripts", "ds.mjs"), ...args], { env: { ...process.env, OCTO_USER_TOKEN: tok, XDG_CONFIG_HOME: cfgHome, OCTO_CONFIG_DIR: "" } })
    let stdout = "", stderr = ""
    p.stdout.on("data", (d) => (stdout += d))
    p.stderr.on("data", (d) => (stderr += d))
    p.on("close", (status) => done({ status, stdout, stderr }))
  })
  const sys = await run("t-admin", "systems")
  expect(sys.status).toBe(0)
  expect(JSON.parse(sys.stdout).find((s: any) => s.id === id)).toMatchObject({ canManage: true, release: "r1", localDraft: false })
  expect((await run("t-admin", "cat", id, "agent/SKILL.md")).stdout).toContain(`name: design-system-${id}`)
  expect((await run("t-admin", "files", id, "agent/tokens")).stdout).toContain("agent/tokens/tokens.md")
  // 本机草稿：pull → 改文件 → check（后台校验、刷新工作区）→ status 显示有改动
  const pulled = JSON.parse((await run("t-admin", "pull", id)).stdout)
  expect(pulled).toMatchObject({ localDraft: true, baseRelease: "r1", modified: false, newerReleaseExists: false })
  expect(pulled.dir).toBe(path.join(cfgHome, "octo", "workspaces", "design-system", id, "files"))
  const sysFile = path.join(pulled.dir, "system.json")
  const sj = JSON.parse(readFileSync(sysFile, "utf8"))
  writeFileSync(sysFile, JSON.stringify({ ...sj, texts: { ...sj.texts, summary: `${sj.texts?.summary ?? ""}（Agent 改）` } }, null, 2))
  // 再 pull 不覆盖本机修改
  expect(JSON.parse((await run("t-admin", "pull", id)).stdout).modified).toBe(true)
  const chk = await run("t-admin", "check", id)
  expect(chk.status).toBe(0)
  expect(JSON.parse(chk.stdout).ok).toBe(true)
  // 工作区里已是本机内容（设计系统页据此预览）
  const back = await (await get("t-admin", `/api/ws/${id}/local-draft`)).json()
  expect(Buffer.from(back.files["system.json"], "base64").toString("utf8")).toContain("（Agent 改）")
  // 改坏了：check 报错、退出码 2
  writeFileSync(sysFile, JSON.stringify({ ...sj, id: "other" }))
  expect((await run("t-admin", "check", id)).status).not.toBe(0)
  // 放弃
  expect(JSON.parse((await run("t-admin", "discard", id)).stdout).discarded).toBe(true)
  expect(existsSync(pulled.dir)).toBe(false)
  // 不是管理员：403，退出码非 0
  const no = await run("t-member", "pull", id)
  expect(no.status).not.toBe(0)
  expect(no.stderr).toContain("403")
  // 没有令牌：提示重新登录
  expect((await run("", "systems")).stderr).toContain("OCTO_USER_TOKEN")
}, 120_000)
