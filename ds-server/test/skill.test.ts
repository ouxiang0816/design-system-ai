// 12-09 解耦方案 v3：列表带 Skill 名和 Skill 包地址；Skill 包按发布版本下载。
import { afterAll, beforeAll, expect, test } from "bun:test"
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, realpathSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { as, USERS } from "./as.ts"
import { startServer } from "../src/server.ts"
import { seed } from "./seed.ts"

const here = import.meta.dir
const pkg = process.env.DS_TEST_PACKAGE ?? path.resolve(here, "../../../交付包/3-设计系统数据/ict.dsimport")
const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-server-skill-"))
let base = "", stop: () => Promise<void>, id = "", openBase = "", stopOpen: () => Promise<void>
const get = (tok: string, p: string) => fetch(base + as(tok, p))

beforeAll(async () => {
  if (!existsSync(pkg)) return
  const data = path.join(tmp, "data")
  id = await seed(data, pkg, ["E1001"])
  // 发布要浏览器渲染检查：这里跳过渲染，直接用工具包发布一个版本
  const kit = await import(pathToFileURL(path.resolve(here, "../resources/design-system-kit/v2/ds-kit-lib.mjs")).href)
  await new kit.Store(path.join(data, "ds-store"), "octo", "E1001", { render: async () => [] }).publish(id, { note: "测试发布" })
  const s = await startServer({ host: "127.0.0.1", port: 0, auth: true, basePath: "", dataDir: data, resourcesKit: path.resolve(here, "../resources/design-system-kit"), platformAdmins: [], log: { log() {}, warn() {}, error() {} } as never })
  base = `http://127.0.0.1:${s.port}`
  stop = s.stop
  // 同一份数据再开一个不校验权限的后台（正式环境默认就是这样）：成品 Skill 包不带用户身份，跑在这种后台上
  const o = await startServer({ host: "127.0.0.1", port: 0, basePath: "", dataDir: data, resourcesKit: path.resolve(here, "../resources/design-system-kit"), platformAdmins: [], log: { log() {}, warn() {}, error() {} } as never })
  openBase = `http://127.0.0.1:${o.port}`
  stopOpen = o.stop
}, 300_000)
afterAll(async () => { await stop?.(); await stopOpen?.(); rmSync(tmp, { recursive: true, force: true }) })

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

test.skipIf(!existsSync(pkg))("设计系统网站不设门槛：匿名能打开网站和子资源，不再种 Cookie", async () => {
  const r = await fetch(`${base}/ws/${id}/index.html`)
  expect(r.status).toBe(200)
  expect(r.headers.get("set-cookie")).toBeNull()
  expect((await fetch(`${base}/ws/${id}/data/token.json`)).status).toBe(200)
}, 120_000)

test.skipIf(!existsSync(pkg))("管理 Skill：只列给管理员；zip 里带服务地址；脚本不带用户身份，在不校验权限的后台上拉草稿、校验、放弃", async () => {
  expect((await (await get("t-member", "/api/admin-skills")).json()).items).toEqual([])
  expect((await get("t-member", "/api/admin-skills/" + encodeURIComponent("设计系统管理") + ".zip")).status).toBe(403)
  const { items } = await (await get("t-admin", "/api/admin-skills")).json()
  expect(items).toHaveLength(1)
  expect(items[0].skillName).toBe("设计系统管理")
  expect(items[0].skillZipUrl).toMatch(new RegExp("^/api/admin-skills/" + encodeURIComponent("设计系统管理") + "\\.zip\\?v=[a-f0-9]{16}$"))
  const r = await get("t-admin", items[0].skillZipUrl)
  expect(r.status).toBe(200)
  const zip = path.join(tmp, "admin.zip")
  writeFileSync(zip, Buffer.from(await r.arrayBuffer()))
  const out = path.join(tmp, "admin-unz")
  expect(spawnSync("unzip", ["-q", zip, "-d", out]).status).toBe(0)
  const dir = path.join(out, "设计系统管理")
  expect(readFileSync(path.join(dir, "SKILL.md"), "utf8")).toContain("name: 设计系统管理")
  expect(JSON.parse(readFileSync(path.join(dir, "config.json"), "utf8")).server).toBe(base)

  const session = path.join(realpathSync(tmp), "session") // 编辑会话的工作目录：草稿放在 ds-draft-<id>/
  mkdirSync(session, { recursive: true })
  // 服务在本进程里：子进程要异步跑，不能用 spawnSync 卡住事件循环
  const run = (tok: string, ...args: string[]) => new Promise<{ status: number | null; stdout: string; stderr: string }>((done) => {
    const p = spawn("node", [path.join(dir, "scripts", "ds.mjs"), ...args], { cwd: session, env: { ...process.env, OCTO_DS_SERVER_URL: openBase, OCTO_USER_ACCOUNT: USERS[tok]?.account ?? "", OCTO_USER_NAME: USERS[tok]?.name ?? "", DS_DRAFT_ROOT: "" } })
    let stdout = "", stderr = ""
    p.stdout.on("data", (d) => (stdout += d))
    p.stderr.on("data", (d) => (stderr += d))
    p.on("close", (status) => done({ status, stdout, stderr }))
  })
  const sys = await run("t-admin", "systems")
  expect(sys.status).toBe(0)
  expect(JSON.parse(sys.stdout).find((s: any) => s.id === id)).toMatchObject({ canManage: true, release: "r1", localDraft: false })
  expect((await run("t-admin", "cat", id, "agent/SKILL.md")).stdout).toContain(`name: design-system-${id}`)
  expect((await run("t-admin", "files", id, "agent/tokens")).stdout).toContain("agent/tokens/tokens.css")
  // 12-21：新版包没有 tokens.md，tokens 命令改从 tokens.css 找；Skill 里引用的发布版本文件都要在包里
  const tk = await run("t-admin", "tokens", id, "primary")
  expect(tk.status).toBe(0)
  expect(tk.stdout).toMatch(/^--[\w-]*primary[\w-]*:/m)
  const listed = (await run("t-admin", "files", id)).stdout
  const skillMd = readFileSync(path.join(dir, "SKILL.md"), "utf8")
  for (const m of skillMd.matchAll(/`(agent\/[\w./-]+)`/g)) expect([m[1], listed.includes(m[1])]).toEqual([m[1], true])
  // 草稿：pull（下载编辑数据包到会话目录）→ 改文件 → check（本机校验、生成预览，不连后台）→ status 显示有改动
  const pulled = JSON.parse((await run("t-admin", "pull", id)).stdout)
  expect(pulled).toMatchObject({ localDraft: true, baseRelease: "r1", modified: false, newerReleaseExists: false })
  expect(pulled.dir).toBe(path.join(session, `ds-draft-${id}`, "files"))
  for (const f of ["edit.html", "preview.html", "engine/ds-local.mjs", "engine/ds-kit-lib.mjs", "meta.json"]) expect(existsSync(path.join(session, `ds-draft-${id}`, f))).toBe(true)
  const sysFile = path.join(pulled.dir, "system.json")
  const sj = JSON.parse(readFileSync(sysFile, "utf8"))
  writeFileSync(sysFile, JSON.stringify({ ...sj, texts: { ...sj.texts, summary: `${sj.texts?.summary ?? ""}（Agent 改）` } }, null, 2))
  // 再 pull 不覆盖本机修改
  expect(JSON.parse((await run("t-admin", "pull", id)).stdout).modified).toBe(true)
  const chk = await run("t-admin", "check", id)
  expect([chk.status, chk.stderr.slice(0, 400)]).toEqual([0, ""])
  expect(JSON.parse(chk.stdout).ok).toBe(true)
  // 预览在本机生成了
  expect(existsSync(path.join(session, `ds-draft-${id}`, ".local", "ds-store", id, "preview", "site", "token.json"))).toBe(true)
  // 不能发布
  expect((await run("t-admin", "publish", id, "x")).status).not.toBe(0)
  // 改坏了：check 报错、退出码 2
  writeFileSync(sysFile, JSON.stringify({ ...sj, id: "other" }))
  expect((await run("t-admin", "check", id)).status).not.toBe(0)
  // 放弃
  expect(JSON.parse((await run("t-admin", "discard", id)).stdout).discarded).toBe(true)
  expect(existsSync(pulled.dir)).toBe(false)
  // 没有工号也能用（脚本本来就不带身份）
  expect((await run("", "pull", id)).status).toBe(0)
}, 120_000)
