// ICT 试跑（2026-11-28）暴露的 6 个导出问题：没有组件分类、单一外观、@keyframes、不带引号的 class、rem、公共规则挪进基础样式后的先后顺序。
// 用 ICT 的转化工作目录（源规范没有分类，正好覆盖这些情况）直接导出，不经过绕行脚本。
import { describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { migrateV6 } from "../src/migrate/v6.ts"
import { normalizeV6Tokens } from "../src/migrate/prototype.ts"
import { cpSync, writeFileSync } from "node:fs"
import { keyframesCss, literalIn, loadSource, validateSource } from "../src/core/index.ts"
import { build } from "../src/build/build.ts"

const ICT = path.resolve(import.meta.dir, "../../04_产出件/设计系统/ict/ICT设计系统")

describe("基础", () => {
  test("keyframesCss 输出 @keyframes；没有时为空", () => {
    expect(keyframesCss([{ name: "sp", frames: [{ at: "to", declarations: [{ prop: "transform", value: "rotate(360deg)" }] }] }])).toBe("@keyframes sp{to{transform:rotate(360deg)}}")
    expect(keyframesCss(undefined)).toBe("")
  })
  test("时长不算写死的尺寸", () => {
    expect(literalIn("sp 1s linear infinite")).toBeUndefined()
    expect(literalIn("all 200ms ease")).toBeUndefined()
    expect(literalIn("12px")).toMatchObject({ kind: "size" })
  })
})

// 转化 Skill 输出里没有 Token 名的值（源规范给了值、没给名字）以前会被迁移静默丢掉
describe("没有 Token 名的条目", () => {
  test("字号上的行高、无名字体家族生成 Token；用法条目记到被引用的 Token；其余列为未迁移", () => {
    const v6: any = {
      typography: { groups: [{ id: "styles", kind: "styles", tokens: [{ name: "text-sm", token: "text-sm", fontSize: "12px", lineHeight: "19.2px", refs: { fontSize: "text-sm", lineHeight: null } }] }], families: [{ name: "HarmonyOS Sans SC", token: null, stack: "\"HarmonyOS Sans SC\", sans-serif" }] },
      spacing: { groups: [{ id: "常用场景", label: "常用场景", tokens: [{ name: "按钮之间", token: null, value: "16px", ref: "space-size-16", kind: "usage" }, { name: "无从安放", token: null, value: "3px" }] }] },
    }
    const n = normalizeV6Tokens(v6)
    expect(v6.typography.groups[0].tokens[0].refs.lineHeight).toBe("font-line-height-sm")
    expect(v6.typography.families[0].token).toBe("font-family-harmonyos-sans-sc")
    expect(n.derived.map((d) => d.name)).toEqual(["font-line-height-sm", "font-family-harmonyos-sans-sc"])
    expect(n.usage.get("space-size-16")).toEqual(["按钮之间"])
    expect(n.unmapped).toEqual(["常用场景：无从安放"])
  })
})

// describe 的函数体在收集测试时就会执行，所以缺样例时整段不注册
if (existsSync(path.join(ICT, "_trace/preview.src"))) describe("没有组件分类的规范（ICT）直接导出", () => {
  const out = path.join(mkdtempSync(path.join(os.tmpdir(), "dskit-flat-")), "source")
  const report = migrateV6(ICT, out, undefined, { specName: "ICT领域PC端设计规范" }) as { exceptions: { kind: string; detail: string }[]; keyframes: string[] }
  const read = (rel: string) => JSON.parse(readFileSync(path.join(out, rel), "utf8"))
  const base = read("styles/base.json")
  const comps = readdirSync(path.join(out, "components/组件"))

  test("没有分类：全部组件归入「组件」，并在报告里说明", () => {
    const ix = read("components/index.json")
    expect(ix.categories.map((c: { label: string }) => c.label)).toEqual(["组件"])
    expect(ix.categories[0].items.length).toBe(comps.length)
    expect(comps.length).toBeGreaterThan(20)
    expect(report.exceptions.some((e) => e.kind === "统一分类")).toBe(true)
  })
  test("@keyframes 迁进基础样式，animation 照旧引用", () => {
    expect(report.keyframes).toContain("sp")
    expect(base.keyframes.find((k: { name: string }) => k.name === "sp").frames.length).toBeGreaterThan(0)
    expect(JSON.stringify(base.rules)).not.toMatch(/to\{transform/)
  })
  test("样式里不再有 rem（换成尺寸 Token）", () => {
    const styles = JSON.stringify(base.rules) + comps.map((c) => JSON.stringify(read(`components/组件/${c}/component.json`).styles)).join("")
    expect(styles).not.toMatch(/\d(\.\d+)?rem\b/)
  })
  test("不带引号的 class 也算数：开关借用的 spin 类保留", () => {
    const sw = comps.find((c) => /switch/.test(c))!
    expect(JSON.stringify(read(`components/组件/${sw}/component.json`))).toContain("spin")
  })
  test("挪进基础样式后会被组件样式盖住的公共规则提高了权重（页签悬停 / 禁用）", () => {
    const sels = base.rules.map((r: { selector: string }) => r.selector)
    expect(sels).toContain(".t.hov.hov")
    expect(sels).toContain(".t.dis.dis")
    expect(report.exceptions.some((e) => e.kind === "提高权重")).toBe(true)
  })
  test("字号 Token 不叫 font-size-x（text-sm…）也进网站的字体栏", () => {
    const site = JSON.parse(build(loadSource(out), { version: "0.0.0-test" }).files.get("site/token.json")!)
    const styles = site.typography.groups.find((g: { kind?: string }) => g.kind === "styles")
    expect(styles.tokens.length).toBe(12)
    expect(styles.tokens[0]).toMatchObject({ name: "text-sm", fontSize: "12px" })
  })
  test("源规范「12px / 1.6」的行高和文字说明里的字体家族都迁成了 Token，网站每级字号都有行高", () => {
    const tokens = read("tokens.json").tokens
    expect(tokens["font-line-height-sm"]).toMatchObject({ $type: "dimension", $value: "19.2px", group: "typography-styles" })
    expect(Object.values(tokens).some((t: any) => t.$type === "fontFamily")).toBe(true)
    const site = JSON.parse(build(loadSource(out), { version: "0.0.0-test" }).files.get("site/token.json")!)
    expect(site.typography.groups.find((g: { kind?: string }) => g.kind === "styles").tokens.every((t: { lineHeight: string | null }) => !!t.lineHeight)).toBe(true)
    expect(site.typography.families.length).toBe(1)
    expect(report.exceptions.some((e) => e.kind === "补全 Token")).toBe(true)
  })
  test("文字样式不完整时校验给提醒（去掉行高、字体家族后）", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "dskit-typo-"))
    cpSync(out, dir, { recursive: true })
    const doc = JSON.parse(readFileSync(path.join(dir, "tokens.json"), "utf8"))
    for (const n of Object.keys(doc.tokens)) if (/^font-line-height-|^font-family-/.test(n)) delete doc.tokens[n]
    writeFileSync(path.join(dir, "tokens.json"), JSON.stringify(doc))
    const w = validateSource(dir).warnings.filter((x) => x.code === "TYPOGRAPHY_INCOMPLETE")
    expect(w.length).toBe(2)
    expect(validateSource(out).warnings.some((x) => x.code === "TYPOGRAPHY_INCOMPLETE")).toBe(false)
  })
  test("迁移结果校验没有错误", () => {
    const r = validateSource(out)
    expect(r.errors.map((e) => `${e.code} ${e.file} ${e.message}`)).toEqual([])
  })
})
