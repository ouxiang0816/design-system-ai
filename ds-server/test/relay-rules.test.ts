// 门户代发（ctx.fetch）的放行规则 + 后台给门户的放行配置 /api/relay-config
import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { checkRelay, cleanHeaders, validPrefix } from "../../admin-console/packages/portal/src/relay-rules.ts"
import { startServer } from "../src/server.ts"

const O = "https://octo-beta.hdesign.huawei.com"
const allow = ["/main/rest.root/xxx/subscribe/"]

test("内置地址只读放行；配置的前缀可 GET / POST；没配置的拒绝", () => {
  expect(checkRelay("/main/rest.root/workspace/pixsoFile/library?fileKey=a", O, [])).toEqual({ ok: true, url: `${O}/main/rest.root/workspace/pixsoFile/library?fileKey=a`, method: "GET" })
  expect(checkRelay("/api/static/x.png", O, []).ok).toBe(true)
  expect(checkRelay("/main/rest.root/workspace/pixsoFile/library", O, [], "POST").ok).toBe(false)
  expect(checkRelay("/main/rest.root/xxx/subscribe/list", O, allow, "post")).toEqual({ ok: true, url: `${O}/main/rest.root/xxx/subscribe/list`, method: "POST" })
  expect(checkRelay(`${O}/main/rest.root/xxx/subscribe/list?a=1`, O, allow).ok).toBe(true)
  expect(checkRelay("/main/rest.root/xxx/subscribe/list", O, allow, "DELETE").ok).toBe(false)
  expect(checkRelay("/main/rest.root/other", O, allow).ok).toBe(false)
  expect(checkRelay("/main/rest.root/xxx/subscribe/list", O, []).ok).toBe(false)
})

test("不能借门户请求别的域名、绕路径", () => {
  for (const u of ["https://evil.example/main/rest.root/xxx/subscribe/", "//evil.example/main/rest.root/xxx/subscribe/", "/\\evil.example/x", "http://octo-beta.hdesign.huawei.com/main/rest.root/xxx/subscribe/", `https://user:pw@octo-beta.hdesign.huawei.com/main/rest.root/xxx/subscribe/`, "javascript:alert(1)", "main/rest.root/xxx/subscribe/"]) {
    expect(checkRelay(u, O, allow).ok).toBe(false)
  }
  // ../ 绕出前缀：按规范化后的路径判断
  expect(checkRelay("/main/rest.root/xxx/subscribe/../../admin", O, allow).ok).toBe(false)
  expect(checkRelay("/main/rest.root/xxx/subscribe/%2e%2e/%2e%2e/admin", O, allow).ok).toBe(false)
  // 配置本身不合格的前缀不生效
  for (const p of ["/", "//evil", "/main/../", "main/", "/a b/", "https://x/", "/main/?a"]) expect(validPrefix(p)).toBe(false)
  expect(validPrefix("/main/mock/")).toBe(true)
  expect(checkRelay("/anything", O, ["//evil"]).ok).toBe(false)
})

test("网站带的 Cookie、uiplusToken 等请求头丢掉，普通的保留", () => {
  expect(cleanHeaders({ "content-type": "application/json", Cookie: "a=1", uiplusToken: "x", Authorization: "b", "X-Trace": "1", "bad name": "1", "x-n": "a\r\nb" })).toEqual({ "content-type": "application/json", "X-Trace": "1" })
  expect(cleanHeaders([["accept", "application/json"], ["cookie", "z"]])).toEqual({ accept: "application/json" })
  expect(cleanHeaders(undefined)).toEqual({})
})

const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-relay-"))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))
const start = (extra: object) => startServer({ host: "127.0.0.1", port: 0, basePath: "/design-system-server", dataDir: path.join(tmp, "d" + Math.random()), resourcesKit: path.resolve(import.meta.dir, "../resources/design-system-kit"), platformAdmins: [], render: async () => [], log: { log() {}, warn() {}, error() {} } as never, ...extra })

test("/api/relay-config：放行前缀（不合格的丢掉）+ 门户域名（配了对外地址用它，没配按请求头）", async () => {
  const a = await start({ relayAllowPaths: "/main/rest.root/xxx/subscribe/, //evil ,/main/../x,/,/main/mock/", publicUrl: "https://octo-beta.hdesign.huawei.com/" })
  try {
    const j = await (await fetch(`http://127.0.0.1:${a.port}/design-system-server/api/relay-config`)).json()
    expect(j).toEqual({ allowPaths: ["/main/rest.root/xxx/subscribe/", "/main/mock/"], portalOrigin: "https://octo-beta.hdesign.huawei.com" })
  } finally { await a.stop() }
  const b = await start({})
  try {
    const j = await (await fetch(`http://127.0.0.1:${b.port}/design-system-server/api/relay-config`, { headers: { "x-forwarded-proto": "https", "x-forwarded-host": "portal.example" } })).json()
    expect(j).toEqual({ allowPaths: [], portalOrigin: "https://portal.example" })
  } finally { await b.stop() }
})
