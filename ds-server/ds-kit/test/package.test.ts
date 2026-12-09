import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { checkPackage, writePackage } from "../src/package/package.ts"
import { DsError } from "../src/store/index.ts"
import { Store, startService } from "./helpers/store.ts"
import { KIT_VERSION } from "../src/core/version.ts"
import { migrateV6 } from "../src/migrate/v6.ts"
// 排版检查要开浏览器，只在专门的排版测试里打开（那里显式传 DS_CHECK_LAYOUT=1）
process.env.DS_CHECK_LAYOUT ??= "0"

const FIXTURE = path.join(import.meta.dir, "fixtures/gts/source")
const tmp = (p = "dskit-pkg-") => mkdtempSync(path.join(os.tmpdir(), p))
const OPTS = { converter: { name: "规范转化 Skill", version: "7.0.0" }, sourceSpec: { name: "gts设计规范", via: "规范 Skill 包" } }
/** a package from the fixture, optionally edited before packing */
function pack(edit?: (src: string) => void) {
  const work = tmp()
  cpSync(FIXTURE, path.join(work, "src"), { recursive: true })
  edit?.(path.join(work, "src"))
  writePackage(path.join(work, "src"), path.join(work, "gts.dsimport"), OPTS)
  return path.join(work, "gts.dsimport")
}
const editJson = (file: string, fn: (d: any) => void) => { const d = JSON.parse(readFileSync(file, "utf8")); fn(d); writeFileSync(file, JSON.stringify(d, null, 2)) }
const button = (src: string) => path.join(src, "components/通用类/button/component.json")
const tabs = (src: string) => path.join(src, "components/导航类/tabs/component.json")
const store = () => path.join(tmp("dskit-st-"), "store")
const code = async (p: Promise<unknown>) => { try { await p; return "ok" } catch (e) { return e instanceof DsError ? e.code : String(e) } }

describe("导入包（最小验证第 5 步的 7 项）", () => {
  test("1 合格的包导入空仓库：未发布，有导入记录和来源快照", async () => {
    const root = store()
    const r = await new Store(root, "admin").importPackage(pack())
    expect(r).toMatchObject({ ok: true, systemId: "gts", revision: 1, needsFix: [] })
    const reg = JSON.parse(readFileSync(path.join(root, "registry.json"), "utf8"))
    expect(reg.systems.gts.status).toBe("unpublished")
    const rec = path.join(root, "gts/imports", r.importId!)
    for (const f of ["manifest.json", "导入报告.md", "result.json", "source/system.json"]) expect(existsSync(path.join(rec, f))).toBe(true)
    expect(new Store(root, "octo").imports("gts").length).toBe(1)
  }, 30000)
  test("2 导出后被改动的包：IMPORT_HASH", async () => {
    const p = pack()
    editJson(path.join(p, "source/tokens.json"), (d) => (d.tokens["color-brand"].$value = "#000000"))
    expect(await code(new Store(store(), "admin").importPackage(p))).toBe("IMPORT_HASH")
  })
  test("3 不支持的格式版本：IMPORT_FORMAT，并说明支持的版本", () => {
    const p = pack()
    editJson(path.join(p, "manifest.json"), (d) => (d.format = "octo-dsimport/9"))
    const c = checkPackage(p)
    expect(c.rejected[0].code).toBe("IMPORT_FORMAT")
    expect(c.rejected[0].message).toContain("octo-dsimport/1")
  })
  test("4 组件引用了不存在的 Token：IMPORT_INVALID，指出文件", async () => {
    const p = pack((src) => editJson(button(src), (c) => (c.styles.rules[1].declarations[0].value = "var(--no-such-token)")))
    const c = checkPackage(p)
    expect(c.ok).toBe(false)
    expect(c.rejected[0]).toMatchObject({ code: "IMPORT_INVALID", file: "components/通用类/button/component.json" })
    expect(await code(new Store(store(), "admin").importPackage(p))).toBe("IMPORT_INVALID")
  })
  test("5 组件写死颜色：允许导入，记为待修复；不能发布，可以预览", async () => {
    const root = store()
    const r = await new Store(root, "admin").importPackage(pack((src) => editJson(button(src), (c) => (c.styles.rules[1].declarations[0].value = "#ff0000"))))
    expect(r.needsFix).toEqual(["cp_button"])
    const octo = new Store(root, "octo")
    expect(Object.keys(octo.draft("gts").needsFix)).toEqual(["cp_button"])
    expect(await code(octo.publish("gts", { note: "x" }))).toBe("PUBLISH_INVALID")
    expect((await octo.preview("gts")).built).toBe(true)
  }, 30000)
  test("6 在 Octo 里改过后再次导入：不确认时列出覆盖文件、不写入；确认后覆盖，导入记录 2 条，已发布版本不动", async () => {
    const root = store()
    const admin = new Store(root, "admin"), octo = new Store(root, "octo")
    await admin.importPackage(pack())
    await octo.publish("gts", { note: "首发", version: "1.0.0" })
    const t = octo.getSource("gts", "tokens")
    t.content.tokens["radius-size-normal"].$value = "6px"
    await octo.putSource("gts", "tokens", undefined, t.content, t.revision, "改圆角")
    const rev = octo.draft("gts").revision
    try {
      await admin.importPackage(pack())
      throw new Error("应该被拒绝")
    } catch (e) {
      expect((e as DsError).code).toBe("IMPORT_OVERWRITE")
      expect(((e as DsError).detail as { files: string[] }).files).toEqual(["tokens.json"])
    }
    expect(octo.draft("gts").revision).toBe(rev)
    expect(octo.getSource("gts", "tokens").content.tokens["radius-size-normal"].$value).toBe("6px")
    const r = await admin.importPackage(pack(), { confirm: true })
    expect(r.overwrote).toEqual(["tokens.json"])
    expect(octo.imports("gts").length).toBe(2)
    expect(octo.getSource("gts", "tokens").content.tokens["radius-size-normal"].$value).toBe("4px")
    expect(octo.pointer("gts")!.current).toBe("r1")
    expect(octo.releaseIds("gts")).toEqual(["r1"])
  }, 60000)
  test("7 没改过的草稿再次导入：不用确认", async () => {
    const root = store()
    const admin = new Store(root, "admin")
    await admin.importPackage(pack())
    expect((await admin.importPackage(pack())).revision).toBe(2)
  }, 30000)
})

describe("导入包的其他检查", () => {
  test("清单和文件不一致：IMPORT_MANIFEST；工具包主版本不同：IMPORT_KIT_VERSION；缺导入报告：IMPORT_MANIFEST", () => {
    const a = pack()
    editJson(path.join(a, "manifest.json"), (d) => d.components.pop())
    expect(checkPackage(a).rejected[0]).toMatchObject({ code: "IMPORT_MANIFEST", path: "/components" })
    const b = pack()
    editJson(path.join(b, "manifest.json"), (d) => (d.kit = "9.0.0"))
    expect(checkPackage(b).rejected[0].code).toBe("IMPORT_KIT_VERSION")
    const c = pack()
    writeFileSync(path.join(c, "导入报告.md"), "")
    spawnSync("rm", [path.join(c, "导入报告.md")])
    expect(checkPackage(c).rejected[0].code).toBe("IMPORT_MANIFEST")
  })
  test("导入报告固定四节；selfCheck 与校验一致", () => {
    const p = pack((src) => editJson(tabs(src), (c) => (c.styles.rules[1].declarations[0].value = "#00ff00")))
    const md = readFileSync(path.join(p, "导入报告.md"), "utf8")
    for (const h of ["## 组件与 Pattern", "## 自动处理", "## 推断待审核", "## 处理不了的"]) expect(md).toContain(h)
    expect(md).toContain("PARADIGM_LITERAL_COLOR")
    const m = JSON.parse(readFileSync(path.join(p, "manifest.json"), "utf8"))
    expect(m.selfCheck).toMatchObject({ ok: false, needsFix: ["cp_tabs"] })
  })
  test("zip 包可以直接导入（外面包一层文件夹也行）", async () => {
    const p = pack()
    const zip = path.join(path.dirname(p), "gts.dsimport.zip")
    spawnSync("zip", ["-qr", zip, "gts.dsimport"], { cwd: path.dirname(p) })
    expect((await new Store(store(), "admin").importPackage(zip)).ok).toBe(true)
  }, 30000)
})

describe("导入后在 Octo 里逐个修待修复项", () => {
  test("修好一个组件时，另一个组件原有的错误不挡写入；新增错误仍被拒绝；全部修好后可以发布", async () => {
    const root = store()
    const bad = (f: string) => editJson(f, (c) => (c.styles.rules[1].declarations[0].value = "#ff0000"))
    await new Store(root, "admin").importPackage(pack((src) => { bad(button(src)); bad(tabs(src)) }))
    const octo = new Store(root, "octo")
    expect(Object.keys(octo.draft("gts").needsFix).sort()).toEqual(["cp_button", "cp_tabs"])
    const good = JSON.parse(readFileSync(button(FIXTURE), "utf8"))
    const r1 = await octo.putSource("gts", "component", "button", good, octo.draft("gts").revision, "修按钮颜色")
    expect(r1.written).toBe(true)
    expect(Object.keys(octo.draft("gts").needsFix)).toEqual(["cp_tabs"])
    const worse = structuredClone(good)
    worse.styles.rules[1].declarations[0].value = "#123456"
    const r2 = await octo.putSource("gts", "component", "button", worse, octo.draft("gts").revision)
    expect(r2.written).toBe(false)
    expect(r2.errors.map((i) => i.code)).toEqual(["PARADIGM_LITERAL_COLOR"])
    const goodTabs = JSON.parse(readFileSync(tabs(FIXTURE), "utf8"))
    await octo.putSource("gts", "component", "tabs", goodTabs, octo.draft("gts").revision, "修页签颜色")
    expect(octo.draft("gts").needsFix).toEqual({})
    expect((await octo.publish("gts", { note: "修好后首发", version: "1.0.0" })).releaseId).toBe("r1")
  }, 60000)
})

describe("HTTP 导入接口", () => {
  test("后台角色按路径或上传 zip 导入；Octo 角色不能导入；被拒绝时返回错误码", async () => {
    const root = store()
    const admin = await startService({ store: root, role: "admin" })
    const octo = await startService({ store: root, role: "octo" })
    const post = (s: typeof admin, p: string, body: BodyInit, type: string) => fetch(s.url + p, { method: "POST", headers: { "x-ds-token": s.token, "content-type": type }, body }).then(async (r) => ({ status: r.status, json: await r.json() }))
    try {
      const p = pack()
      expect((await post(octo, "/api/import", JSON.stringify({ path: p }), "application/json")).status).toBe(403)
      expect((await post(admin, "/api/import", JSON.stringify({ path: p }), "application/json")).json).toMatchObject({ ok: true, systemId: "gts" })
      const tampered = pack()
      editJson(path.join(tampered, "source/tokens.json"), (d) => (d.tokens["color-brand"].$value = "#000000"))
      const rej = await post(admin, "/api/import", JSON.stringify({ path: tampered }), "application/json")
      expect(rej.status).toBe(422)
      expect(rej.json.errors[0].code).toBe("IMPORT_HASH")
      const zip = path.join(path.dirname(p), "up.zip")
      spawnSync("zip", ["-qr", zip, "."], { cwd: p })
      const up = await post(admin, "/api/import", readFileSync(zip), "application/zip")
      expect(up.json).toMatchObject({ ok: true, revision: 2 })
      const imports = await fetch(`${admin.url}/api/systems/gts/imports`, { headers: { "x-ds-token": admin.token } }).then((r) => r.json())
      expect(imports.imports.length).toBe(2)
    } finally {
      await admin.stop()
      await octo.stop()
    }
  }, 60000)
})

// W6 acceptance: GTS export -> import -> build equals the W4 build. Needs DS_GTS_LEGACY_DIR, DS_GTS_PROTO_DIR, DS_GTS_W4_BUILD; skipped when unset.
const LEGACY = process.env.DS_GTS_LEGACY_DIR ?? "" // 旧版 GTS 工作目录（v6），没设置时跳过
const PROTO = process.env.DS_GTS_PROTO_DIR ?? ""
const W4 = process.env.DS_GTS_W4_BUILD ?? "" // W4 全量迁移的构建结果
describe.skipIf(!LEGACY || !PROTO || !W4 || !existsSync(path.join(LEGACY, "_trace/preview.src")) || !existsSync(W4))("GTS：导入包 → 导入 → 构建，和 W4 一致", () => {
  test("发布出的 site/、agent/ 和 W4 构建逐字节一致", async () => {
    const work = tmp()
    const report = migrateV6(LEGACY, path.join(work, "src/source"), PROTO, { specName: "gts设计规范（Markdown）" })
    writePackage(path.join(work, "src/source"), path.join(work, "gts.dsimport"), { ...OPTS, migrateReport: report as never })
    const root = path.join(work, "store")
    await new Store(root, "admin").importPackage(path.join(work, "gts.dsimport"))
    await new Store(root, "octo").publish("gts", { note: "导入包首发", version: "2.3.0" })
    const baseline = path.join(work, "baseline")
    cpSync(W4, baseline, { recursive: true })
    const check = path.join(baseline, "agent/scripts/check.mjs")
    // The builder patch number is provenance, not a change to generated visuals or rules.
    writeFileSync(check, readFileSync(check, "utf8").replace(/由 octo-ds-kit \d+\.\d+\.\d+ 构建生成/, `由 octo-ds-kit ${KIT_VERSION} 构建生成`))
    const registration = path.join(baseline, "agent/OCTO_DESIGN_SYSTEM.json")
    const reg = JSON.parse(readFileSync(registration, "utf8"))
    reg.source.converter = `octo-ds-kit ${KIT_VERSION}`
    writeFileSync(registration, JSON.stringify(reg, null, 2) + "\n")
    const r = spawnSync("diff", ["-rq", baseline, path.join(root, "gts/releases/r1")], { encoding: "utf8" })
    expect(r.stdout.trim().split("\n")).toEqual([`Only in ${path.join(root, "gts/releases/r1")}: release.json`])
  }, 120000)
})

describe.skipIf(!LEGACY || !PROTO || !W4 || !existsSync(path.join(import.meta.dir, "../dist/ds-kit.mjs")))("单文件版（Node 运行，转化 Skill 用）", () => {
  test("node dist/ds-kit.mjs check-package 和后台检查一致", () => {
    const p = pack()
    const r = spawnSync("node", [path.join(import.meta.dir, "../dist/ds-kit.mjs"), "check-package", p], { encoding: "utf8" })
    expect(r.status).toBe(0)
    expect(r.stdout).toContain("可以导入")
  })
})
