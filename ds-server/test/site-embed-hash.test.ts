// 12-18 编辑页刷新后丢嵌入模式：栏目导航改写 # 时保留嵌入参数（embed、in、account、name），刷新时 # 里没有就从会话存储恢复。
// 直接取 site.js 里这段代码，在假的 location / sessionStorage / history 里跑。
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import vm from "node:vm"

const src = readFileSync(path.resolve(import.meta.dir, "../resources/design-system-kit/site/site.js"), "utf8")
const start = src.indexOf("const EMB_KEYS=")
const end = src.indexOf("\n", src.indexOf("const secHash="))
const code = src.slice(start, end)

const PATH = "/design-system-server/ws/ict/local/E1001/index.html"
function boot(hash: string, store: Map<string, string>, pathname = PATH) {
  const loc = { pathname, search: "", hash }
  const replaced: string[] = []
  const ctx = {
    URLSearchParams,
    location: loc,
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)) },
    history: { state: null, replaceState: (_s: unknown, _t: string, url: string) => { replaced.push(url); loc.hash = url.slice(url.indexOf("#")) } },
  }
  vm.runInNewContext(`${code}\nthis.EMBP = EMBP; this.secHash = secHash`, ctx)
  const c = ctx as unknown as { EMBP: URLSearchParams | null; secHash: (k: string) => string }
  return { EMBP: c.EMBP, secHash: c.secHash, loc, replaced }
}

test("打开时的嵌入参数在切栏目后仍在地址里", () => {
  const store = new Map<string, string>()
  const a = boot("#embed=1&in=session&account=E1001&name=%E6%BC%94%E7%A4%BA", store)
  expect(a.EMBP && Object.fromEntries(a.EMBP)).toEqual({ embed: "1", in: "session", account: "E1001", name: "演示" })
  const h = new URLSearchParams(a.secHash("components").slice(1))
  expect(Object.fromEntries(h)).toEqual({ embed: "1", in: "session", account: "E1001", name: "演示", sec: "components" })
  // 用切栏目后的地址刷新：还是管理模式
  const b = boot(a.secHash("components"), store)
  expect(b.EMBP?.get("account")).toBe("E1001")
  expect(b.replaced).toEqual([])
})

test("# 被改成纯栏目名（旧版本行为）后刷新：从会话存储恢复参数并补回地址，栏目保留", () => {
  const store = new Map<string, string>()
  boot("#embed=1&in=session&account=E1001&name=x", store)
  const b = boot("#color", store)
  expect(b.EMBP?.get("account")).toBe("E1001")
  expect(b.EMBP?.get("in")).toBe("session")
  expect(Object.fromEntries(new URLSearchParams(b.loc.hash.slice(1)))).toEqual({ embed: "1", in: "session", account: "E1001", name: "x", sec: "color" })
  // 什么都没有的 # 也恢复
  expect(boot("", store).EMBP?.get("account")).toBe("E1001")
})

test("浏览器直接打开（没有嵌入参数、没存过）：不进管理模式，栏目地址照旧 #栏目", () => {
  const store = new Map<string, string>()
  const a = boot("#components", store, "/design-system-server/ws/ict/index.html")
  expect(a.EMBP).toBeNull()
  expect(a.secHash("color")).toBe("#color")
  // 存的参数只对同一个地址路径有效
  boot("#embed=1&account=E1001", store)
  expect(boot("#components", store, "/design-system-server/ws/ict/index.html").EMBP).toBeNull()
})
