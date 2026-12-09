// 交互状态在生成的页面上真实生效：定格类 → 真实 :hover / :active；只改行内样式的状态 → 状态类
import { describe, expect, test } from "bun:test"
import path from "node:path"
import { baseTwins, interactionClasses, loadSource, rulesCss, twinSelector, validateComponent, contextOf } from "../src/core/index.ts"
import { build } from "../src/build/build.ts"
import { extractInlineStates } from "../src/migrate/states.ts"
import type { Component } from "../src/core/types.ts"

const src = loadSource(path.join(import.meta.dir, "fixtures/gts/source"))
const button = structuredClone(src.components.find((c) => c.data.id === "button")!.data)
const base = src.styles?.rules ?? []
const G = ":where(:not(.disabled):not(.dis):not([disabled]))"

describe("定格类 → 真实交互", () => {
  test("伪类替换在定格类所在的那一段：.nv.hover .i → .nv:hover .i；守卫不加权重", () => {
    expect(twinSelector(".nv.hover .i", { hover: ":hover" })).toBe(`.nv${G}:hover .i`)
    expect(twinSelector(".btn.primary.hover", { hover: ":hover" })).toBe(`.btn.primary${G}:hover`)
  })
  test("状态类重复写（.t.hov.hov 加权重）：每一处都换成伪类，不残留状态类", () => {
    expect(twinSelector(".t.hov", { hov: ":hover" })).toBe(`.t${G}:hover`)
    expect(twinSelector(".t.hov.hov", { hov: ":hover" })).toBe(`.t${G}:hover:hover`)
    expect(twinSelector(".tabs .t.hov.hov", { hov: ":hover" })).toBe(`.tabs .t${G}:hover:hover`)
    expect(twinSelector(".btn.act.act .i", { act: ":active" })).toBe(`.btn${G}:active:active .i`)
    expect(twinSelector(".in.foc.foc", { foc: ":focus-visible" })).toBe(`.in${G}:focus-visible:focus-visible`)
    expect(twinSelector(".hov.hov", { hov: ":hover" })).toBeUndefined()
    // 括号里的是另一段选择器，不跟着换
    expect(twinSelector(".a:has(.b.foc):not(:has(.c.foc)) .d", { foc: ":focus-visible" })).toBe(`.a:has(.b${G}:focus-visible):not(:has(.c.foc)) .d`)
  })
  test("单独的 .hover（会匹配所有元素）不生成", () => {
    expect(twinSelector(".list .hover", { hover: ":hover" })).toBeUndefined()
  })
  test("按渲染结果识别状态类：数据放在哪里都能认出来", () => {
    const m = interactionClasses(button, [...button.styles.rules, ...base]).map
    expect(Object.values(m)).toContain(":hover")
  })
  test("公共样式里的定格规则：真实规则紧跟在原规则后面", () => {
    const t = baseTwins(base, src.components.map((c) => c.data))
    expect(t.conflicts).toEqual([])
    const css = build(src, { version: "1.0.0" }).files.get("agent/components/gts.css")!.split("\n")
    const i = css.findIndex((l) => l.startsWith(".gts-btn.gts-primary.gts-hover{"))
    expect(i).toBeGreaterThan(-1)
    expect(css[i + 1]).toStartWith(".gts-btn.gts-primary:where(")
  })
  test("默认状态写在行内的值会挡住真实悬停：只有这些属性加 !important", () => {
    const c: Component = structuredClone(button)
    c.template = '<span class="lk {{cls}}" style="{{st}}">文字</span>'
    c.props = []
    c.propData = {}
    c.overrides = []
    c.exclude = []
    c.states = { key: "state", label: "状态", default: "default", values: [{ value: "default", label: "默认" }, { value: "hover", label: "悬停", interaction: "hover" }] }
    c.stateData = { default: { cls: "", st: "color:var(--a)" }, hover: { cls: "hover", st: "color:" } }
    const rules = [{ selector: ".lk", declarations: [{ prop: "color", value: "var(--b)" }] }, { selector: ".lk.hover", declarations: [{ prop: "color", value: "var(--c)" }, { prop: "background", value: "var(--d)" }] }]
    const r = interactionClasses(c, rules)
    expect(r.map).toEqual({ hover: ":hover" })
    expect(r.important).toEqual({ hover: ["color"] })
    expect(rulesCss(rules, { pseudo: r.map, important: r.important })).toContain(`.lk${G}:hover{color:var(--c) !important;background:var(--d)}`)
  })
})

describe("只改行内样式的交互状态 → 状态类", () => {
  const anchor = (): Component => ({
    ...structuredClone(button),
    id: "anchor", name: "锚点", props: [], propData: {}, overrides: [], exclude: [],
    template: '<div class="anchor"><span class="row" style="{{s1}}">一</span><span class="row" style="{{s2}}">二</span><span class="row" style="height:var(--h);color:inherit">三</span></div>',
    states: { key: "state", label: "状态", default: "default", values: [{ value: "default", label: "默认" }, { value: "hover", label: "悬停", interaction: "hover" }] },
    stateData: { default: { s1: "height:var(--h);color:var(--brand)", s2: "height:var(--h);color:inherit" }, hover: { s1: "height:var(--h);color:var(--brand)", s2: "height:var(--h);color:var(--hov)" } },
    styles: { ...button.styles, rules: [{ selector: ".anchor", declarations: [{ prop: "display", value: "flex" }] }] },
  })
  test("差异属性移到规则；元素在这个状态加 hover 类；同类的静态元素也去掉这个默认值", () => {
    const r = extractInlineStates(anchor())
    expect(r.changed.map((x) => x.selector)).toEqual([".anchor span.row"])
    const c = r.component
    expect(c.template).toContain('class="row {{s2State}}" style="{{s2}}"')
    expect(c.template).toContain('style="height:var(--h)">三')
    expect(c.stateData.hover).toMatchObject({ s2: "height:var(--h)", s2State: "hover" })
    expect(c.stateData.default).toMatchObject({ s2: "height:var(--h)", s2State: "" })
    expect(c.styles.rules.slice(1)).toEqual([
      { selector: ".anchor span.row", declarations: [{ prop: "color", value: "inherit" }] },
      { selector: ".anchor span.row.hover", declarations: [{ prop: "color", value: "var(--hov)" }] },
    ])
    expect(interactionClasses(c).map).toEqual({ hover: ":hover" })
  })
  test("多个元素联动的状态不处理，留给交互脚本；校验给出提醒", () => {
    const c = anchor()
    c.stateData.hover = { s1: "height:var(--h);color:var(--x)", s2: "height:var(--h);color:var(--y)" }
    const r = extractInlineStates(c)
    expect(r.changed).toEqual([])
    expect(r.skipped[0].why).toContain("交互脚本")
    const v = validateComponent(c, "components/导航类/anchor/component.json", contextOf(src))
    expect(v.warnings.map((i) => i.code)).toContain("INTERACTION_NO_CLASS")
  })
})

describe("样式语法", () => {
  test("括号不配对的选择器报 STYLE_SYNTAX（浏览器会丢掉它和后面的样式）", () => {
    const c: Component = structuredClone(button)
    c.styles = { ...c.styles, rules: [...c.styles.rules, { selector: ":where(.btn", declarations: [{ prop: "font", value: "inherit" }] }] }
    const v = validateComponent(c, "components/操作类/button/component.json", contextOf(src))
    expect(v.errors.map((i) => i.code)).toContain("STYLE_SYNTAX")
  })
})

describe("写死值的判定", () => {
  const withRule = (decl: { prop: string; value: string }) => {
    const c: Component = structuredClone(button)
    c.styles = { ...c.styles, rules: [...c.styles.rules, { selector: ".btn-x", declarations: [decl] }] }
    return validateComponent(c, "components/操作类/button/component.json", contextOf(src)).errors.map((i) => i.message)
  }
  const tk = Object.keys(contextOf(src).tokens).find((n) => n.startsWith("color"))!
  test("已定义 Token 的兜底值不算写死", () => {
    expect(withRule({ prop: "background", value: `var(--${tk}, #fff)` }).join()).not.toContain("写死")
  })
  test("Token 没定义时，兜底值就是实际显示的值：照报，并说明原因", () => {
    expect(withRule({ prop: "background", value: "var(--not-a-token, rgb(0 0 0 / 30%))" }).join()).toContain("没有定义")
  })
  test("尺寸按源规范保留，不算写死（em、ch、px 都一样）；颜色照报", () => {
    expect(withRule({ prop: "min-width", value: "2ch" }).join()).not.toContain("写死")
    expect(withRule({ prop: "flex", value: "1 1 8em" }).join()).not.toContain("写死")
    expect(withRule({ prop: "min-width", value: "13px" }).join()).not.toContain("写死")
    expect(withRule({ prop: "color", value: "#333" }).join()).toContain("写死")
  })
})

describe("页面级公共样式", () => {
  test("公共样式给 html / body 设背景、尺寸：提醒（多半是源展示页外壳混进来）；只设字体颜色不提醒", async () => {
    const { validateSource } = await import("../src/core/validate.ts")
    const s = structuredClone(src)
    s.styles = { ...s.styles!, rules: [{ selector: "html", declarations: [{ prop: "background", value: "var(--x)" }] }, { selector: "body", declarations: [{ prop: "color", value: "inherit" }, { prop: "margin", value: "0" }] }] }
    const w = validateSource(s).warnings.filter((i) => i.code === "STYLE_PAGE_LEVEL")
    expect(w.length).toBe(1)
    expect(w[0].message).toContain("background")
  })
})

describe("可点组件缺悬停 / 按下：只提示，不阻断", () => {
  const plain = (template: string, rules: { selector: string; declarations: { prop: string; value: string }[] }[], id = "chip-x"): Component => ({
    ...structuredClone(button),
    id, enName: id, props: [], propData: {}, overrides: [], exclude: [],
    template, states: { key: "state", label: "状态", default: "default", values: [{ value: "default", label: "默认" }] },
    stateData: { default: {} }, styles: { ...button.styles, rules },
  })
  test("cursor:pointer 的组件没有悬停、按下 → 一条警告，列出缺的状态，不给颜色值", () => {
    const c = plain('<span class="opt-x">选项</span>', [{ selector: ".opt-x", declarations: [{ prop: "cursor", value: "pointer" }] }])
    const v = validateComponent(c, "components/x/chip-x/component.json", contextOf(src))
    const w = v.warnings.filter((i) => i.code === "INTERACTION_STATE_MISSING")
    expect(w).toHaveLength(1)
    expect(w[0].message).toContain("悬停、按下")
    expect(w[0].message).not.toMatch(/#[0-9a-f]{3,6}|rgb/i)
    expect(v.errors.some((i) => i.code === "INTERACTION_STATE_MISSING")).toBe(false)
  })
  test("有真实 :hover 规则的只缺按下；不可点的组件不提示", () => {
    const hov = plain('<span class="opt-x">选项</span>', [{ selector: ".opt-x", declarations: [{ prop: "cursor", value: "pointer" }] }, { selector: ".opt-x:hover", declarations: [{ prop: "color", value: "var(--a)" }] }])
    const w = validateComponent(hov, "components/x/chip-x/component.json", contextOf(src)).warnings.filter((i) => i.code === "INTERACTION_STATE_MISSING")
    expect(w.map((i) => i.message.includes("没有按下状态"))).toEqual([true])
    const still = plain('<div class="note-x">说明</div>', [{ selector: ".note-x", declarations: [{ prop: "display", value: "block" }] }], "note-x")
    expect(validateComponent(still, "components/x/note-x/component.json", contextOf(src)).warnings.some((i) => i.code === "INTERACTION_STATE_MISSING")).toBe(false)
    // 里面放了按钮的容器（对话框、表格）不算可点组件
    const box = plain('<div class="box-x"><button class="go-x">确定</button></div>', [{ selector: ".box-x", declarations: [{ prop: "display", value: "block" }] }, { selector: ".go-x", declarations: [{ prop: "cursor", value: "pointer" }] }], "box-x")
    expect(validateComponent(box, "components/x/box-x/component.json", contextOf(src)).warnings.some((i) => i.code === "INTERACTION_STATE_MISSING")).toBe(false)
  })
})
