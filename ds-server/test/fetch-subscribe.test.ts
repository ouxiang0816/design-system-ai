// 组件库取数脚本 fetch-subscribe.js（内网替换点）：接口约定、演示数据和组件明细替身对得上、后台按地址提供（可换成内网的文件）
import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { startServer } from "../src/server.ts"

const here = import.meta.dir
const kit = path.resolve(here, "../resources/design-system-kit")
const file = path.join(kit, "site", "fetch-subscribe.js")
const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-fs-"))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

const leaves = (ns: any[]): any[] => ns.flatMap((n) => (Array.isArray(n.children) ? leaves(n.children) : [n]))

test("演示版按约定导出两个函数；库树的每个库都有 fileKey，且组件明细替身里有这个库", async () => {
  const m = await import(pathToFileURL(file).href)
  expect(typeof m.fetchSubscribedLibraries).toBe("function")
  expect(typeof m.fetchLibraryComponents).toBe("function")
  const r = await m.fetchSubscribedLibraries({ relayFetch: async () => "", host: null })
  const libs = leaves(r.tree)
  expect(libs.length).toBeGreaterThan(3)
  const mock = JSON.parse(readFileSync(path.resolve(here, "../../admin-console/scripts/mock-pixso-library.json"), "utf8")).libraries
  for (const l of libs) {
    expect(typeof l.fileKey).toBe("string")
    expect(typeof l.name).toBe("string")
  }
  expect(libs.some((l) => mock[l.fileKey])).toBe(true)
  // 组件明细：经网站给的中继请求网关地址
  const asked: string[] = []
  const text = await m.fetchLibraryComponents("8mM_mVuB2jY7d4T0oqFCTg", { relayFetch: async (u: string) => (asked.push(u), "{}"), host: null })
  expect(text).toBe("{}")
  expect(asked).toEqual(["/main/rest.root/workspace/pixsoFile/library?fileKey=8mM_mVuB2jY7d4T0oqFCTg"])
  await expect(m.fetchLibraryComponents("x", {})).rejects.toThrow()
})

test("后台提供 /fetch-subscribe.js：默认是工具包自带的，配了 fetchSubscribeFile 就换成那个文件（改了立即生效）", async () => {
  const start = (extra: object) => startServer({ host: "127.0.0.1", port: 0, basePath: "/design-system-server", dataDir: path.join(tmp, "d" + Math.random()), resourcesKit: kit, platformAdmins: [], render: async () => [], log: { log() {}, warn() {}, error() {} } as never, ...extra })
  const a = await start({})
  try {
    const r = await fetch(`http://127.0.0.1:${a.port}/design-system-server/fetch-subscribe.js`)
    expect(r.status).toBe(200)
    expect(r.headers.get("content-type")).toContain("javascript")
    expect(r.headers.get("cache-control")).toBe("no-store")
    expect(await r.text()).toBe(readFileSync(file, "utf8"))
  } finally { await a.stop() }
  const mine = path.join(tmp, "fetch-subscribe.js")
  writeFileSync(mine, "export const v = 1\n")
  const b = await start({ fetchSubscribeFile: mine })
  try {
    const url = `http://127.0.0.1:${b.port}/design-system-server/fetch-subscribe.js`
    expect(await (await fetch(url)).text()).toBe("export const v = 1\n")
    writeFileSync(mine, "export const v = 2\n")
    expect(await (await fetch(url)).text()).toBe("export const v = 2\n")
  } finally { await b.stop() }
})
