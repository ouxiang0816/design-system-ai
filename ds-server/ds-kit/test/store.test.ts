import { describe, expect, test } from "bun:test"
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { schemaIssues } from "../src/core/index.ts"
import { DsError, withLock } from "../src/store/index.ts"
import { Store, startService } from "./helpers/store.ts"

const FIXTURE = path.join(import.meta.dir, "fixtures/gts/source")
const STORE_MOD = path.join(import.meta.dir, "../src/store/index.ts")
const fresh = async () => {
  const root = path.join(mkdtempSync(path.join(os.tmpdir(), "dskit-store-")), "store")
  await new Store(root, "admin").importSource("gts", FIXTURE)
  return root
}
const code = async (p: Promise<unknown>) => {
  try { await p; return "ok" } catch (e) { return e instanceof DsError ? e.code : String(e) }
}
const tmpFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? tmpFiles(path.join(dir, d.name)) : d.name.endsWith(".tmp") ? [path.join(dir, d.name)] : []))

describe("导入、发布、回滚", () => {
  test("导入后未发布；发布 r1；仓库文件都符合格式", async () => {
    const root = await fresh()
    const octo = new Store(root, "octo", "tester")
    expect(octo.listSystems()[0]).toMatchObject({ id: "gts", status: "unpublished", current: null, revision: 1, unpublished: true })
    const r = await octo.publish("gts", { note: "首次发布", version: "2.3.0" })
    expect(r).toMatchObject({ ok: true, releaseId: "r1", version: "2.3.0" })
    expect(octo.listSystems()[0]).toMatchObject({ status: "published", current: "r1", unpublished: false })
    for (const [kind, file] of [["registry", "registry.json"], ["draft", "gts/draft.json"], ["pointer", "gts/pointer.json"], ["release", "gts/releases/r1/release.json"]])
      expect(schemaIssues(kind, JSON.parse(readFileSync(path.join(root, file), "utf8")), file)).toEqual([])
    expect(existsSync(path.join(root, "gts/releases/r1/agent/SKILL.md"))).toBe(true)
  }, 30000)

  test("重新导入后旧的草稿预览作废，重建后是新内容", async () => {
    const root = await fresh()
    const admin = new Store(root, "admin"), octo = new Store(root, "octo")
    expect((await octo.preview("gts")).built).toBe(true)
    const stale = path.join(root, "gts/preview/site/stale.txt")
    writeFileSync(stale, "old")
    expect(await code(admin.importSource("gts", FIXTURE))).toBe("ok")
    expect(existsSync(path.join(root, "gts/preview"))).toBe(false)
    expect((await octo.preview("gts")).built).toBe(true)
    expect(existsSync(stale)).toBe(false)
    expect(existsSync(path.join(root, "gts/preview/site/token.json"))).toBe(true)
  }, 30000)

  test("版本号：按变更建议；不能小于等于已发布的；没有修改不能发布", async () => {
    const root = await fresh()
    const octo = new Store(root, "octo")
    await octo.publish("gts", { note: "a", version: "2.3.0" })
    expect(await code(octo.publish("gts", { note: "b" }))).toBe("PUBLISH_UNCHANGED")
    const t = octo.getSource("gts", "tokens")
    t.content.tokens["radius-size-normal"].$value = "6px"
    await octo.putSource("gts", "tokens", undefined, t.content, t.revision)
    expect(await code(octo.publish("gts", { note: "c", version: "2.2.0" }))).toBe("PUBLISH_VERSION")
    expect((await octo.publish("gts", { note: "改圆角" })).version).toBe("2.4.0") // 1.0 → 1.1 → 1.2 递增
  }, 30000)

  test("回滚只移动指针，历史里记 rollback", async () => {
    const root = await fresh()
    const octo = new Store(root, "octo")
    await octo.publish("gts", { note: "a", version: "1.0.0" })
    const t = octo.getSource("gts", "tokens")
    t.content.tokens["radius-size-normal"].$value = "6px"
    await octo.putSource("gts", "tokens", undefined, t.content, t.revision)
    await octo.publish("gts", { note: "b" })
    await octo.rollback("gts", "r1")
    const p = octo.pointer("gts")!
    expect(p.current).toBe("r1")
    expect(p.history.map((h) => h.reason)).toEqual(["publish", "publish", "rollback"])
    expect(octo.releaseIds("gts")).toEqual(["r1", "r2"])
    expect(await code(octo.rollback("gts", "r9"))).toBe("NOT_FOUND")
  }, 30000)
})

describe("发布失败时指针不变", () => {
  const setup = async () => {
    const root = await fresh()
    const octo = new Store(root, "octo")
    await octo.publish("gts", { note: "a", version: "1.0.0" })
    const t = octo.getSource("gts", "tokens")
    t.content.tokens["radius-size-normal"].$value = "6px"
    await octo.putSource("gts", "tokens", undefined, t.content, t.revision)
    return { root, octo }
  }
  test("构建后、改名前失败：没有 r2，没有残留的 .building", async () => {
    const { root, octo } = await setup()
    octo.hooks.beforeRename = () => { throw new Error("磁盘满了") }
    expect(await code(octo.publish("gts", { note: "b" }))).toBe("PUBLISH_BUILD_FAILED")
    expect(octo.pointer("gts")!.current).toBe("r1")
    expect(readdirSync(path.join(root, "gts/releases"))).toEqual(["r1"])
  }, 30000)
  test("改指针前失败：产物在，指针仍是 r1，会话拿到的仍是 r1", async () => {
    const { octo } = await setup()
    octo.hooks.beforePointer = () => { throw new Error("断电") }
    expect(await code(octo.publish("gts", { note: "b" }))).not.toBe("ok")
    expect(octo.pointer("gts")!.current).toBe("r1")
    expect((await octo.resolve("s", "gts")).releaseId).toBe("r1")
  }, 30000)
  test("草稿有错误：PUBLISH_INVALID", async () => {
    const { root, octo } = await setup()
    const tok = path.join(root, "gts/source/tokens.json")
    writeFileSync(tok, readFileSync(tok, "utf8").replace('"6px"', '"{no-such-token}"'))
    expect(await code(octo.publish("gts", { note: "b" }))).toBe("PUBLISH_INVALID")
    expect(octo.pointer("gts")!.current).toBe("r1")
  }, 30000)
})

describe("写来源", () => {
  test("修订号不一致：REVISION_CONFLICT；校验不过：不写、修订号不变", async () => {
    const root = await fresh()
    const octo = new Store(root, "octo")
    const c = octo.getSource("gts", "component", "button")
    expect(await code(octo.putSource("gts", "component", "button", c.content, c.revision - 1))).toBe("REVISION_CONFLICT")
    const bad = structuredClone(c.content)
    bad.styles.rules[1].declarations[0].value = "#ff0000"
    const r = await octo.putSource("gts", "component", "button", bad, c.revision)
    expect(r.written).toBe(false)
    expect(r.errors.map((i) => i.code)).toContain("PARADIGM_LITERAL_COLOR")
    expect(octo.draft("gts").revision).toBe(c.revision)
    expect(octo.getSource("gts", "component", "button").content).toEqual(c.content)
  }, 30000)
  test("新增组件：写入对应分类目录，并自动加进索引", async () => {
    const root = await fresh()
    const octo = new Store(root, "octo")
    const c = structuredClone(octo.getSource("gts", "component", "button").content)
    Object.assign(c, { id: "button-copy", uid: "cp_button_copy", category: "新分类", design: {} })
    c.styles.rules = c.styles.rules.map((r: { selector: string }) => ({ ...r, selector: r.selector.replace(/\.btn\b/g, ".btnx") }))
    c.template = c.template.replace('class="btn', 'class="btnx')
    const r = await octo.putSource("gts", "component", "button-copy", c, 1, "复制按钮")
    expect(r.errors).toEqual([])
    expect(existsSync(path.join(root, "gts/source/components/新分类/button-copy/component.json"))).toBe(true)
    expect(octo.getSource("gts", "index", "components").content.categories.find((x: { id: string }) => x.id === "新分类").items).toEqual(["button-copy"])
    expect(octo.draft("gts").changes.at(-1)).toMatchObject({ rev: 2, kind: "create", target: { type: "component", id: "button-copy" }, summary: "复制按钮" })
  }, 30000)
  test("角色分工：后台不能写来源、发布；Octo 不能导入", async () => {
    const root = await fresh()
    const admin = new Store(root, "admin")
    expect(await code(admin.publish("gts", { note: "x" }))).toBe("ROLE_FORBIDDEN")
    expect(await code(admin.putSource("gts", "tokens", undefined, {}, 1))).toBe("ROLE_FORBIDDEN")
    expect(await code(new Store(root, "octo").importSource("gts", FIXTURE, { confirm: true }))).toBe("ROLE_FORBIDDEN")
    expect(await code(admin.importSource("gts", FIXTURE))).toBe("ok") // re-import over an unedited draft needs no confirm
  }, 30000)
})

describe("会话绑定", () => {
  test("首次绑定当前版本；发布新版本后旧会话不变、新会话用新版本；升级改绑并记来源；绑定的版本被删则改绑最新", async () => {
    const root = await fresh()
    const octo = new Store(root, "octo")
    await octo.publish("gts", { note: "a", version: "1.0.0" })
    expect(await octo.resolve("old", "gts")).toMatchObject({ releaseId: "r1", latest: "r1", bound: true })
    const t = octo.getSource("gts", "tokens")
    t.content.tokens["radius-size-normal"].$value = "6px"
    await octo.putSource("gts", "tokens", undefined, t.content, t.revision)
    await octo.publish("gts", { note: "改圆角" })
    expect(await octo.resolve("old", "gts")).toMatchObject({ releaseId: "r1", latest: "r2", latestNote: "改圆角", bound: false })
    expect((await octo.resolve("new", "gts")).releaseId).toBe("r2")
    expect(await octo.upgrade("old", "gts")).toMatchObject({ releaseId: "r2", upgraded: true, from: "r1" })
    const b = JSON.parse(readFileSync(path.join(root, "bindings.json"), "utf8"))
    expect(b.sessions.old.gts).toMatchObject({ releaseId: "r2", upgradedFrom: "r1" })
    expect(schemaIssues("bindings", b, "bindings.json")).toEqual([])
    // bound release removed -> rebound to latest
    await octo.resolve("gone", "gts")
    const b2 = JSON.parse(readFileSync(path.join(root, "bindings.json"), "utf8"))
    b2.sessions.gone.gts.releaseId = "r9"
    writeFileSync(path.join(root, "bindings.json"), JSON.stringify(b2))
    expect((await octo.resolve("gone", "gts")).releaseId).toBe("r2")
  }, 30000)
  test("记录绑定失败不影响解析：返回最新版本", async () => {
    const root = await fresh()
    const octo = new Store(root, "octo")
    await octo.publish("gts", { note: "a", version: "1.0.0" })
    writeFileSync(path.join(root, ".lock"), JSON.stringify({ pid: process.pid, role: "admin", at: new Date().toISOString() }))
    const orig = console.warn
    console.warn = () => {}
    const t = Date.now()
    const r = await octo.resolve("s", "gts")
    console.warn = orig
    expect(r).toMatchObject({ releaseId: "r1", bound: false })
    expect(Date.now() - t).toBeLessThan(8000)
  }, 30000)
})

describe("锁", () => {
  test("失效的锁（进程已不在）会被接管", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "dskit-lock-"))
    const lock = path.join(dir, ".lock")
    writeFileSync(lock, JSON.stringify({ pid: 999999, role: "admin", at: new Date().toISOString() }))
    expect(await withLock(lock, "octo", () => "got it")).toBe("got it")
    expect(existsSync(lock)).toBe(false)
  })
  test("有效的锁：等待超时报 LOCKED", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "dskit-lock-"))
    const lock = path.join(dir, ".lock")
    writeFileSync(lock, JSON.stringify({ pid: process.pid, role: "admin", at: new Date().toISOString() }))
    expect(await code(withLock(lock, "octo", () => 1, 300))).toBe("LOCKED")
  })
})

describe("两个进程同时写同一个仓库", () => {
  const child = (root: string, script: string) =>
    new Promise<string>((resolve, reject) => {
      const p = spawn(process.execPath, ["-e", `import { Store, DsError } from ${JSON.stringify(STORE_MOD)}\nconst root = ${JSON.stringify(root)}\n${script}`], { stdio: ["ignore", "pipe", "pipe"] })
      let out = "", err = ""
      p.stdout.on("data", (d) => (out += d))
      p.stderr.on("data", (d) => (err += d))
      p.on("exit", (c) => (c === 0 ? resolve(out) : reject(new Error(err || out))))
    })

  test("各写 10 次 Token（冲突就重读重试）：修订号 = 21，没有半写文件，每次修改都在记录里", async () => {
    const root = await fresh()
    const writer = (tag: string) => `
      const s = new Store(root, "octo", ${JSON.stringify(tag)})
      for (let i = 0; i < 10; i++) {
        for (;;) {
          const t = s.getSource("gts", "tokens")
          t.content.tokens["radius-size-normal"].description = ${JSON.stringify(tag)} + i
          try { await s.putSource("gts", "tokens", undefined, t.content, t.revision, ${JSON.stringify(tag)} + i); break }
          catch (e) { if (!(e instanceof DsError) || !["REVISION_CONFLICT", "LOCKED"].includes(e.code)) throw e }
        }
      }`
    await Promise.all([child(root, writer("A")), child(root, writer("B"))])
    const d = JSON.parse(readFileSync(path.join(root, "gts/draft.json"), "utf8"))
    expect(d.revision).toBe(21)
    expect(d.changes.map((c: { rev: number }) => c.rev)).toEqual(Array.from({ length: 21 }, (_, i) => i + 1))
    expect(d.changes.filter((c: { by: string }) => c.by === "A").length).toBe(10)
    JSON.parse(readFileSync(path.join(root, "gts/source/tokens.json"), "utf8"))
    expect(tmpFiles(root)).toEqual([])
    expect(existsSync(path.join(root, "gts/.lock"))).toBe(false)
  }, 120000)

  test("两个进程各解析 30 个会话、同时发布：不报错，绑定一个不少", async () => {
    const root = await fresh()
    await new Store(root, "octo").publish("gts", { note: "a", version: "1.0.0" })
    const resolver = (tag: string) => `
      const s = new Store(root, "octo")
      await Promise.all(Array.from({ length: 30 }, (_, i) => s.resolve(${JSON.stringify(tag)} + i, "gts")))`
    await Promise.all([child(root, resolver("x")), child(root, resolver("y"))])
    const b = JSON.parse(readFileSync(path.join(root, "bindings.json"), "utf8"))
    expect(Object.keys(b.sessions).length).toBe(60)
    expect(tmpFiles(root)).toEqual([])
  }, 120000)
})

describe("HTTP 服务（后台、Octo 两个端口共用一个仓库）", () => {
  test("令牌、角色、读写、发布、详情页文件、解析", async () => {
    const root = path.join(mkdtempSync(path.join(os.tmpdir(), "dskit-http-")), "store")
    const admin = await startService({ store: root, role: "admin" })
    const octo = await startService({ store: root, role: "octo" })
    const call = async (s: typeof octo, method: string, p: string, body?: unknown, token = s.token) => {
      const r = await fetch(s.url + p, { method, headers: { "x-ds-token": token, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
      return { status: r.status, cache: r.headers.get("cache-control"), json: r.headers.get("content-type")?.includes("json") ? await r.json() : await r.text() }
    }
    try {
      await admin.store.importSource("gts", FIXTURE)
      expect((await call(octo, "GET", "/api/systems", undefined, "wrong")).status).toBe(401)
      const list = await call(octo, "GET", "/api/systems")
      expect(list.cache).toBe("no-store")
      expect(list.json.systems[0]).toMatchObject({ id: "gts", status: "unpublished" })
      const src = await call(octo, "GET", "/api/systems/gts/source/component/button")
      expect(src.json.content.id).toBe("button")
      // admin cannot write; octo can, with revision
      expect((await call(admin, "PUT", "/api/systems/gts/source/component/button", { content: src.json.content, expectedRevision: 1 })).status).toBe(403)
      expect((await call(octo, "PUT", "/api/systems/gts/source/component/button", { content: src.json.content })).status).toBe(409)
      const bad = structuredClone(src.json.content)
      bad.styles.rules[1].declarations[0].value = "#123456"
      const rejected = await call(octo, "PUT", "/api/systems/gts/source/component/button", { content: bad, expectedRevision: 1 })
      expect(rejected.status).toBe(422)
      expect(rejected.json.errors[0].code).toBe("PARADIGM_LITERAL_COLOR")
      const v = await call(octo, "POST", "/api/systems/gts/validate", { kind: "component", key: "button", content: bad })
      expect(v.json.ok).toBe(false)
      // publish, site files, resolve
      expect((await call(admin, "POST", "/api/systems/gts/publish", { note: "x" })).status).toBe(403)
      expect((await call(octo, "POST", "/api/systems/gts/publish", { note: "首发", version: "1.0.0" })).json).toMatchObject({ ok: true, releaseId: "r1" })
      const site = await call(octo, "GET", "/api/systems/gts/releases/r1/site/components/index.json")
      expect(site.cache).toContain("immutable")
      expect(site.json.items.length).toBe(2)
      expect((await call(admin, "GET", "/api/systems/gts/releases/current/site/token.css")).cache).toBe("no-store")
      expect((await call(octo, "GET", "/api/systems/gts/releases/r1/site/../../draft.json")).status).toBe(404)
      const res = await call(octo, "GET", "/api/resolve?session=s1&system=gts")
      expect(res.json).toMatchObject({ ok: true, releaseId: "r1", latest: "r1" })
      expect(res.json.root).toEndWith(path.join("gts", "releases", "r1", "agent"))
      expect((await call(admin, "GET", "/api/resolve?session=s1&system=gts")).status).toBe(403)
      const prev = await call(octo, "POST", "/api/systems/gts/preview", {})
      expect(prev.json).toMatchObject({ ok: true, built: true })
      expect((await call(octo, "GET", "/api/systems/gts/releases/preview/site/token.json")).status).toBe(200)
      expect((await call(octo, "GET", "/api/systems/gts")).json.system.releases[0]).toMatchObject({ releaseId: "r1", version: "1.0.0", note: "首发" })
    } finally {
      await admin.stop()
      await octo.stop()
    }
  }, 60000)
})
