// W1 tests: the GTS fixture is valid; combos equal the prototype output; every W1 error code has a negative test.
import { describe, expect, test } from "bun:test"
import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { combos, contextOf, loadSource, validateComponent, validateSource, type Component, type Result } from "../src/core/index.ts"

const FIXTURE = path.join(import.meta.dir, "fixtures/gts/source")
const PROTO_BUILD = process.env.DS_PROTO_BUILD ?? "" // 最小验证原型渲染器的 build/components，没设置时跳过
const BUTTON = "components/通用类/button/component.json"
const TABS = "components/导航类/tabs/component.json"

function copy() {
  const dir = mkdtempSync(path.join(tmpdir(), "dskit-"))
  cpSync(FIXTURE, dir, { recursive: true })
  return dir
}
const edit = (dir: string, rel: string, fn: (j: any) => void) => {
  const p = path.join(dir, rel)
  const j = JSON.parse(readFileSync(p, "utf8"))
  fn(j)
  writeFileSync(p, JSON.stringify(j, null, 2))
}
const codes = (r: Result) => [...r.errors, ...r.warnings].map((i) => i.code)
const mutate = (rel: string, fn: (j: any) => void) => {
  const dir = copy()
  edit(dir, rel, fn)
  return validateSource(dir)
}
const button = () => JSON.parse(readFileSync(path.join(FIXTURE, BUTTON), "utf8")) as Component
const checkButton = (fn: (c: Component) => void) => {
  const c = button()
  fn(c)
  return validateComponent(c, BUTTON, contextOf(loadSource(FIXTURE), "button"))
}
const addAlert = (c: Component, mods = ["alert"]) => {
  c.props[0].values.push({ value: "alert", label: "警示按钮" })
  c.propData[c.props[0].key].alert = { mods, label: "注意" }
}
const rule = (c: Component, selector: string, decl: Record<string, string>) =>
  c.styles.rules.push({ selector, declarations: Object.entries(decl).map(([prop, value]) => ({ prop, value })) })

describe("fixture", () => {
  test("GTS Button/Tabs fixture is valid; only warnings are its page-level base styles", () => {
    const r = validateSource(FIXTURE)
    expect(r.errors).toEqual([])
    // GTS 转化时把预览页的 html,body{overflow:hidden} 和 body 底色带进了公共样式（同失败案例 1），校验如实提醒
    expect(r.warnings.map((w) => `${w.code} ${w.path}`)).toEqual(["STYLE_PAGE_LEVEL /rules/1/selector", "STYLE_PAGE_LEVEL /rules/2/selector"])
  })

  test.if(!!PROTO_BUILD && existsSync(PROTO_BUILD))("combos render exactly as the minimal-validation prototype (40 combos)", () => {
    const src = loadSource(FIXTURE)
    let n = 0
    for (const { data } of src.components) {
      const proto = JSON.parse(readFileSync(path.join(PROTO_BUILD, data.category, data.id, "combos.json"), "utf8")) as { key: string; html: string }[]
      const mine = Object.fromEntries(combos(data).map((c) => [c.key, c.html]))
      for (const p of proto) {
        expect(mine[p.key]).toBe(p.html)
        n++
      }
      expect(Object.keys(mine).length).toBe(proto.length)
    }
    expect(n).toBe(40)
  })
})

describe("error codes", () => {
  test("SCHEMA_INVALID: missing field", () => expect(codes(mutate(BUTTON, (j) => delete j.docs))).toContain("SCHEMA_INVALID"))
  test("SCHEMA_INVALID: unsupported format version", () => expect(codes(mutate("tokens.json", (j) => (j.$schema = "octo-tokens/9")))).toContain("SCHEMA_INVALID"))
  test("ID_FORMAT: id differs from directory", () => expect(codes(mutate(BUTTON, (j) => (j.id = "btn")))).toContain("ID_FORMAT"))
  test("ID_DUPLICATE: uid reused", () => expect(codes(mutate(TABS, (j) => (j.uid = "cp_button")))).toContain("ID_DUPLICATE"))
  test("REF_TOKEN_MISSING: style references unknown token", () =>
    expect(codes(checkButton((c) => (c.styles.rules[0].declarations[0].value = "var(--color-orange-hot)")))).toContain("REF_TOKEN_MISSING"))
  test("REF_TOKEN_MISSING: token references unknown token", () =>
    expect(codes(mutate("tokens.json", (j) => (j.tokens["color-link"].$value = "{color-nope}")))).toContain("REF_TOKEN_MISSING"))
  test("REF_CYCLE", () =>
    expect(codes(mutate("tokens.json", (j) => { j.tokens["color-brand"].$value = "{color-link}" }))).toContain("REF_CYCLE"))
  test("REF_TYPE", () =>
    expect(codes(mutate("tokens.json", (j) => (j.tokens["color-link"].$value = "{space-size-4}")))).toContain("REF_TYPE"))
  test("REF_PROP_VALUE: override condition on a value that does not exist", () =>
    expect(codes(checkButton((c) => (c.overrides![0].when = { variant: "ghost" })))).toContain("REF_PROP_VALUE"))
  test("INDEX_MISMATCH", () => expect(codes(mutate("components/index.json", (j) => j.categories[0].items.push("ghost")))).toContain("INDEX_MISMATCH"))
  test("UNSAFE_HTML: script / event handler / javascript: in a template, not waivable", () => {
    const withTpl = (extra: string) => checkButton((c) => { c.template = c.template.replace(/>/, `>${extra}`) })
    for (const bad of ["<script>alert(1)</script>", '<img src=x onerror="fetch(1)">', '<a href="javascript:alert(1)">x</a>', '<a href="&#106;avascript:alert(1)">x</a>', '<iframe src="/api"></iframe>', '<meta http-equiv="refresh" content="0;url=/">'])
      expect(codes(withTpl(bad))).toContain("UNSAFE_HTML")
    const waived = checkButton((c) => { c.template = c.template.replace(/>/, "><script>x</script>"); c.waivers = [{ code: "UNSAFE_HTML", why: "想豁免" }] })
    expect(waived.ok).toBe(false) // waivers 只接受 PARADIGM_* 代码（结构校验就拒绝）；就算放开，也不会把 UNSAFE_HTML 降级
    expect(codes(checkButton(() => {}))).not.toContain("UNSAFE_HTML")
  })
  test("PARADIGM_LITERAL_COLOR: hex", () => expect(codes(checkButton((c) => { addAlert(c); rule(c, ".btn.alert", { background: "#FFB800" }) }))).toContain("PARADIGM_LITERAL_COLOR"))
  test("PARADIGM_LITERAL_COLOR: rgb", () => expect(codes(checkButton((c) => { addAlert(c); rule(c, ".btn.alert", { color: "rgb(0,0,0)", background: "var(--color-alert)" }) }))).toContain("PARADIGM_LITERAL_COLOR"))
  test("写死的尺寸按源规范保留，不报错（样式、行内样式都一样）", () => {
    expect(codes(checkButton((c) => { addAlert(c); rule(c, ".btn.alert", { background: "var(--color-alert)", padding: "0 20px", height: "48px" }) }))).toEqual([])
    expect(codes(checkButton((c) => (c.stateData.loading.style = "width:248px")))).toEqual([])
  })
  test("PARADIGM_LITERAL_*: inline style", () => expect(codes(checkButton((c) => (c.stateData.loading.style = "opacity:.8;color:#333")))).toContain("PARADIGM_LITERAL_COLOR"))
  test("PARADIGM_DATA_MISSING", () => expect(codes(checkButton((c) => c.props[0].values.push({ value: "ghost", label: "幽灵按钮" })))).toContain("PARADIGM_DATA_MISSING"))
  test("PARADIGM_STATES", () =>
    expect(codes(checkButton((c) => { c.states.values = c.states.values.filter((s) => s.value !== "disabled"); delete c.stateData.disabled }))).toContain("PARADIGM_STATES"))
  test("PARADIGM_CLASS_UNDEFINED: invented class", () => expect(codes(checkButton((c) => addAlert(c)))).toContain("PARADIGM_CLASS_UNDEFINED"))
  test("PARADIGM_CLASS_BORROWED: another component's class", () =>
    expect(codes(checkButton((c) => { addAlert(c, ["alert", "tb"]); rule(c, ".btn.alert", { background: "var(--color-alert)" }) }))).toContain("PARADIGM_CLASS_BORROWED"))
  test("PARADIGM_DOCS", () => expect(codes(checkButton((c) => (c.docs.use = [])))).toContain("PARADIGM_DOCS"))
  test("PARADIGM_DOMAIN_RULE: forbidClass", () =>
    expect(codes(mutate("system.json", (j) => j.domainRules.push({ id: "no-icon-btn", text: "不使用纯图标按钮", scope: "paradigm", check: { kind: "forbidClass", classes: ["icon"] } })))).toContain("PARADIGM_DOMAIN_RULE"))
  test("PARADIGM_DOMAIN_RULE: forbidValue", () =>
    expect(codes(mutate("system.json", (j) => j.domainRules.push({ id: "no-full-radius", text: "按钮不用全圆角", scope: "both", check: { kind: "forbidValue", pattern: "radius-size-full", props: ["border-radius"] } })))).toContain("PARADIGM_DOMAIN_RULE"))
  test("RENDER_TEMPLATE: syntax", () => expect(codes(checkButton((c) => (c.template = c.template.replace("{{/spin}}", ""))))).toContain("RENDER_TEMPLATE"))
  test("RENDER_TEMPLATE: two roots", () => expect(codes(checkButton((c) => (c.template = c.template + "<span></span>")))).toContain("RENDER_TEMPLATE"))
  test("TOKEN_TIER (warning): component uses a palette token", () => {
    const r = checkButton((c) => (c.styles.rules[1].declarations[0].value = "var(--blue-50)"))
    expect(r.ok).toBe(true)
    expect(r.warnings.map((w) => w.code)).toContain("TOKEN_TIER")
  })
  test("COMBO_DUPLICATE (warning)", () => {
    const r = checkButton((c) => (c.propData.variant.secondary = { ...c.propData.variant.primary }))
    expect(r.warnings.map((w) => w.code)).toContain("COMBO_DUPLICATE")
  })
  test("TEXT_LITERAL_EQUALS_TOKEN (warning)", () => {
    const dir = copy()
    writeFileSync(path.join(dir, "guides/design.md"), "主色是 #0067D1。\n")
    const r = validateSource(dir)
    expect(r.ok).toBe(true)
    expect(r.warnings.map((w) => w.code)).toContain("TEXT_LITERAL_EQUALS_TOKEN")
  })
})

describe("patterns", () => {
  const withPattern = (pattern: any) => {
    const dir = copy()
    mkdirSync(path.join(dir, "patterns/页面/list-page"), { recursive: true })
    writeFileSync(path.join(dir, "patterns/页面/list-page/pattern.json"), JSON.stringify(pattern))
    writeFileSync(path.join(dir, "patterns/index.json"), JSON.stringify({ $schema: "octo-index/1", categories: [{ id: "页面", label: "页面", order: 1, items: ["list-page"] }] }))
    return validateSource(dir)
  }
  const base = (layoutChildren: unknown[]) => ({
    $schema: "octo-pattern/1", uid: "pt_list", id: "list-page", name: "列表页", category: "页面", status: "stable", contentArea: "main",
    styles: { rules: [{ selector: ".toolbar", declarations: [{ prop: "display", value: "flex" }, { prop: "gap", value: "var(--space-size-16)" }] }] },
    layout: { region: "main", children: [{ region: "toolbar", class: "toolbar", children: layoutChildren }] },
    docs: { summary: "列表页" },
  })
  test("a valid pattern with component nodes passes", () => {
    const r = withPattern(base([{ component: "button", props: { variant: "primary" }, slots: { label: "新建" } }]))
    expect(r.errors).toEqual([])
  })
  test("REF_COMPONENT_MISSING", () => expect(codes(withPattern(base([{ component: "pagination" }])))).toContain("REF_COMPONENT_MISSING"))
  test("REF_PROP_VALUE: pattern uses a variant that does not exist", () => expect(codes(withPattern(base([{ component: "button", props: { variant: "ghost" } }])))).toContain("REF_PROP_VALUE"))
  test("PARADIGM_CLASS_BORROWED: raw HTML re-implements a component", () => expect(codes(withPattern(base([{ html: '<button class="btn primary">新建</button>' }])))).toContain("PARADIGM_CLASS_BORROWED"))
})

describe("minimal-validation regression: the 10 bad edits are all rejected", () => {
  const cases: [string, (c: Component) => void][] = [
    ["写死颜色", (c) => { addAlert(c); rule(c, ".btn.alert", { background: "#FFB800" }) }],
    ["写死 rgb 颜色", (c) => { addAlert(c); rule(c, ".btn.alert", { color: "rgb(0,0,0)", background: "var(--color-alert)" }) }],
    ["行内样式写死颜色", (c) => (c.stateData.loading.style = "opacity:.8;color:#333")],
    ["不存在的 Token", (c) => { addAlert(c); rule(c, ".btn.alert", { background: "var(--color-orange-hot)" }) }],
    ["变体缺数据", (c) => c.props[0].values.push({ value: "ghost", label: "幽灵按钮" })],
    ["发明的类名", (c) => addAlert(c)],
    ["借用其他组件的类", (c) => { addAlert(c, ["alert", "tb"]); rule(c, ".btn.alert", { background: "var(--color-alert)" }) }],
    ["模板语法错误", (c) => (c.template = c.template.replace("{{/spin}}", ""))],
    ["缺使用规则", (c) => (c.docs.use = [])],
    ["行内样式写死值", (c) => (c.stateData.loading.style = "opacity:.8;color:#333")],
  ]
  for (const [name, fn] of cases) test(name, () => expect(checkButton(fn).ok).toBe(false))
  test("a correct alert variant passes", () => {
    const r = checkButton((c) => { addAlert(c); rule(c, ".btn.alert", { background: "var(--color-alert)", color: "var(--color-text-primary)" }) })
    expect(r.errors).toEqual([])
  })
})

describe("识别类校验 PIXSO_IDENTITY", () => {
  const withIdentity = (ic: string, also?: string) => {
    const s = loadSource(FIXTURE)
    s.components.find((c) => c.data.id === "button")!.data.design!.pixso!.identityClass = ic
    if (also) s.components.find((c) => c.data.id === "tabs")!.data.design!.pixso!.identityClass = also
    return validateSource(s)
  }
  test("识别类在每个组合的根元素上：通过", () => {
    expect(withIdentity("btn").errors).toEqual([])
  })
  test("不在根元素上：报错", () => {
    const r = withIdentity("spin")
    expect(r.errors.map((i) => i.code)).toContain("PIXSO_IDENTITY")
  })
  test("两个组件用同一个识别类：报错", () => {
    const r = withIdentity("btn", "btn")
    expect(r.errors.some((i) => i.code === "PIXSO_IDENTITY" && i.message.includes("已被组件"))).toBe(true)
  })
})
