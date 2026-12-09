// 本机草稿同步：本机为准、后台是临时副本。
import { expect, test } from "bun:test"
import { createDraftSync, type DraftApi } from "../src/portal/local-draft.ts"
import type { HostWorkspace } from "../src/portal/host.ts"

const hashOf = (files: Record<string, string>) => Object.keys(files).sort().map((k) => `${k}=${files[k]}`).join("|")

function setup() {
  const local: { files: Record<string, string>; meta: unknown } | { files: null; meta: null } = { files: null, meta: null } as never
  const box = { local: local as { files: Record<string, string> | null; meta: unknown } }
  const ws: HostWorkspace = {
    read: async () => (box.local.files ? { files: { ...box.local.files }, meta: box.local.meta, hash: hashOf(box.local.files) } : null),
    stat: async () => (box.local.files ? { hash: hashOf(box.local.files), meta: box.local.meta, files: Object.keys(box.local.files).length } : null),
    write: async (_k, files, meta) => { box.local = { files: { ...files }, meta: meta === undefined ? box.local.meta : meta }; return { hash: hashOf(files) } },
    remove: async () => { box.local = { files: null, meta: null } },
  }
  const server = { release: "r1", published: { "system.json": "v1" } as Record<string, string>, work: null as Record<string, string> | null, puts: 0 }
  const api: DraftApi = {
    localBase: async () => ({ baseRelease: server.release, hash: hashOf(server.published), files: { ...server.published } }),
    putLocal: async (_id, files) => { server.puts++; server.work = { ...files }; return { hash: hashOf(files), reloaded: true, ok: true } },
    getLocal: async () => ({ hash: hashOf(server.work!), baseRelease: server.release, files: { ...server.work! } }),
  }
  let reloads = 0
  const sync = createDraftSync("gts", ws, api, () => reloads++)
  return { sync, box, server, reloads: () => reloads }
}

test("打开：本机没有就从发布版本拉，再上传；已有就用本机的", async () => {
  const s = setup()
  await s.sync.open()
  expect(s.box.local.files).toEqual({ "system.json": "v1" })
  expect(s.box.local.meta).toMatchObject({ baseRelease: "r1" })
  expect(s.server.work).toEqual({ "system.json": "v1" })
  s.box.local.files = { "system.json": "mine" }
  await s.sync.open()
  expect(s.server.work).toEqual({ "system.json": "mine" })
})

test("网站改了 → 取回写本机（meta 保留），之后轮询不重复上传", async () => {
  const s = setup()
  await s.sync.open()
  s.server.work = { "system.json": "form-edit" }
  await s.sync.pullBack()
  expect(s.box.local.files).toEqual({ "system.json": "form-edit" })
  expect(s.box.local.meta).toMatchObject({ baseRelease: "r1" })
  const puts = s.server.puts
  expect(await s.sync.poll()).toBe(false)
  expect(s.server.puts).toBe(puts)
  expect(s.reloads()).toBe(0)
})

test("Agent 改了本机 → 轮询发现、上传、刷新网站；Agent 放弃草稿 → 重新拉发布版本", async () => {
  const s = setup()
  await s.sync.open()
  s.box.local.files = { "system.json": "agent-edit" }
  expect(await s.sync.poll()).toBe(true)
  expect(s.server.work).toEqual({ "system.json": "agent-edit" })
  expect(s.reloads()).toBe(1)
  s.box.local = { files: null, meta: null }
  expect(await s.sync.poll()).toBe(true)
  expect(s.box.local.files).toEqual({ "system.json": "v1" })
  expect(s.reloads()).toBe(2)
})

test("发布后：本机草稿换成新发布版本", async () => {
  const s = setup()
  await s.sync.open()
  s.box.local.files = { "system.json": "edit" }
  s.server.release = "r2"
  s.server.published = { "system.json": "edit" }
  await s.sync.published()
  expect(s.box.local.meta).toMatchObject({ baseRelease: "r2" })
  expect(s.reloads()).toBe(1)
})
