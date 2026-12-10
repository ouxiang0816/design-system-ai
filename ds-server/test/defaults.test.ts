// 这一期的默认行为：接口都在 /design-system-server 前缀下；权限校验没开（auth 缺省），谁都能管理、用管理台。
import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { startServer } from "../src/server.ts"
import { seed } from "./seed.ts"

const here = import.meta.dir
const pkg = process.env.DS_TEST_PACKAGE ?? path.resolve(here, "../../../交付包/3-设计系统数据/ict.dsimport")
const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-server-defaults-"))
const P = "/design-system-server"
let base = "", stop: () => Promise<void>, seeded = ""
const get = async (p: string, init: RequestInit = {}) => {
  const r = await fetch(base + p, init)
  const t = await r.text()
  let j: any; try { j = JSON.parse(t) } catch { j = t }
  return { status: r.status, body: j }
}

beforeAll(async () => {
  if (existsSync(pkg)) seeded = await seed(path.join(tmp, "data"), pkg, ["E1001"])
  const s = await startServer({ host: "127.0.0.1", port: 0, dataDir: path.join(tmp, "data"), resourcesKit: path.resolve(here, "../resources/design-system-kit"), platformAdmins: ["E9000"], log: { log() {}, warn() {}, error() {} } as never })
  base = `http://127.0.0.1:${s.port}`
  stop = s.stop
}, 300_000)
afterAll(async () => { await stop?.(); rmSync(tmp, { recursive: true, force: true }) })

test("接口都在 /design-system-server 下；不带前缀 404", async () => {
  expect((await get(`${P}/healthz`)).status).toBe(200)
  expect((await get("/healthz")).status).toBe(404)
  expect((await get("/api/list")).status).toBe(404)
  expect((await get(`${P}x/api/list`)).status).toBe(404)
  expect((await get(`${P}/api/list`)).status).toBe(200)
})

test("权限校验默认不开：匿名也是平台管理员，能用管理台；管理 Skill 列给所有人，地址带前缀", async () => {
  expect((await get(`${P}/api/me`)).body).toMatchObject({ employeeId: "anonymous", platformAdmin: true })
  expect((await get(`${P}/api/me?account=E2002`)).body).toMatchObject({ employeeId: "E2002", platformAdmin: true })
  expect((await get(`${P}/admin-api/systems`)).status).toBe(200)
  const skills = (await get(`${P}/api/admin-skills`)).body.items
  expect(skills[0].skillZipUrl).toStartWith(`${P}/api/admin-skills/`)
  expect((await fetch(base + skills[0].skillZipUrl)).status).toBe(200)
})

test.skipIf(!existsSync(pkg))("列表里的网站、封面、Skill 包地址都带前缀；谁都能管理", async () => {
  const row = (await get(`${P}/api/list`)).body.systems.find((s: any) => s.id === seeded)
  expect(row.siteUrl).toBe(`${P}/ws/${seeded}/index.html`)
  expect(row.canManage).toBe(true)
  expect((await get(row.siteUrl)).status).toBe(200)
  expect((await get(`${P}/api/ws/${seeded}/local-draft/base`)).status).toBe(200)
}, 120_000)
