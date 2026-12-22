// 12-09 交互对照表与通用交互脚本：从片段差异算出切换的类名；脚本只切换已有类名；片段只是外观时输入类组件要放原生控件
import { describe, expect, test, afterAll } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs"
import { spawnSync } from "node:child_process"
import os from "node:os"
import path from "node:path"
import { loadSource } from "../src/core/index.ts"
import { openBrowser } from "../src/core/renderCheck.ts"
import { build } from "../src/build/build.ts"
import { computeInteractions, cssClass, inputResetCss, optionFeedbackCss, optionKinds, parseHtml, selectorClasses } from "../src/build/interactions.ts"
import type { Component, Source } from "../src/core/types.ts"

const SVG = '<svg class="i" viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>'
const comp = (id: string, name: string, enName: string, template: string, extra: Partial<Component> = {}, rules: string[] = []): Component => ({
  $schema: "octo-component/1", uid: `cp_${id}`, id, name, enName, category: "组件", status: "stable",
  props: [], states: { key: "state", label: "状态", default: "default", values: [{ value: "default", label: "默认" }] },
  template, propData: {}, stateData: { default: {} },
  styles: { rules: rules.map((selector) => ({ selector, declarations: [{ prop: "color", value: "var(--c)" }] })) },
  docs: { summary: name, use: ["用"] },
  ...extra,
} as unknown as Component)

// 外观型（div/span 画的）组件，和 ICT 片段同样的写法
const checkbox = comp("checkbox", "复选框", "Checkbox",
  `<div class="checkbox col"><span class="opt"><span class="check half"></span>全部</span><span class="opt"><span class="check on">${SVG}</span>机房 A</span><span class="opt"><span class="check on">${SVG}</span>机房 B</span><span class="opt"><span class="check"></span>机房 C</span></div>`,
  {}, [".check", ".check.on", ".check.half", ".opt"])
const radio = comp("radio", "单选框", "Radio", `<div class="radio-box"><span class="opt"><span class="radio on"></span>IPv4</span><span class="opt"><span class="radio"></span>IPv6</span></div>`, {}, [".radio", ".radio.on"])
const tabs = comp("tabs", "页签", "Tabs", `<div class="tabs"><span class="t on">概览</span><span class="t">性能</span><span class="t dis">日志</span></div>`, {}, [".t", ".t.on"])
const sw = comp("switch", "开关", "Switch", `<span class="switch opt"><span class="sw {{cls}}"></span>自动告警</span>`, {
  props: [{ key: "value", label: "状态", values: [{ value: "off", label: "关" }, { value: "on", label: "开" }], default: "off" }],
  propData: { value: { off: { cls: "" }, on: { cls: "on" } } },
} as Partial<Component>, [".sw", ".sw.on"])
const input = comp("input", "输入框", "Input", `<div class="input-box"><div class="input {{cls}}"><span class="ph">请输入</span></div></div>`, {
  states: { key: "state", label: "状态", default: "default", values: [{ value: "default", label: "默认" }, { value: "focus", label: "聚焦", interaction: "focus" }] },
  stateData: { default: { cls: "" }, focus: { cls: "foc" } },
} as Partial<Component>, [".input", ".input.foc"])
const button = comp("button", "按钮", "Button", `<div class="btns"><button class="btn primary">确定</button><button class="btn">取消</button></div>`, {}, [".btn", ".btn.primary"])
const ALL = [checkbox, radio, tabs, sw, input, button]
const ix = computeInteractions(ALL, { prefix: "x" })
const kind = (t: string) => ix.kinds.find((k) => k.target === t)

describe("片段解析", () => {
  test("元素树、内部 HTML、是否含文字", () => {
    const [r] = parseHtml(`<span class="a b"><span class="c">${SVG}</span>文字<br><input type="text"></span>`)
    expect(r.classes).toEqual(["a", "b"])
    expect(r.children.map((c) => c.tag)).toEqual(["span", "br", "input"])
    expect(r.children[0].inner).toBe(SVG)
    expect(r.children[0].text).toBe(false)
    expect(r.text).toBe(true)
  })
})

describe("选择器转义（Tailwind 类）", () => {
  test("带 : [ ] ( ) , . 和数字开头的类名能转义、能还原", () => {
    const cls = ["hover:text-[color:var(--x)]", "grid-cols-[1fr,2fr]", "2xl:p-1", "w-1.5"]
    const sel = cls.map(cssClass).join("")
    expect(sel).toBe(".hover\\:text-\\[color\\:var\\(--x\\)\\].grid-cols-\\[1fr\\,2fr\\].\\32 xl\\:p-1.w-1\\.5")
    expect(selectorClasses(`${sel},.a.b,button[role="tab"]`)).toEqual([cls, ["a", "b"]])
  })
  test("只剩禁用类的元素不当作交互目标", () => {
    const r = comp("radio", "单选框", "Radio", `<div class="g"><span class="dis on">A</span><span class="dis">B</span></div>`)
    expect(computeInteractions([r], { prefix: "w" }).kinds).toEqual([])
  })
})

describe("对照表：只从片段差异算", () => {
  test("复选：兄弟项之间的差异 → 勾选类、半选类、勾号内容，点击区域是选项", () => {
    const k = kind(".x-check")!
    expect(k.mode).toBe("multi")
    expect(k.item).toBe(".x-opt")
    expect(k.on.classes).toEqual(["x-on"])
    expect(k.on.html).toContain("<svg")
    expect(k.off).toEqual({ classes: [], attrs: {}, html: "" })
    expect(k.mixed?.classes).toEqual(["x-half"])
  })
  test("单选、页签：每组只有一个选中 → 组内互斥", () => {
    expect(kind(".x-radio")?.mode).toBe("single")
    expect(kind(".x-t")?.mode).toBe("single")
    expect(kind(".x-t")?.on.html).toBeUndefined() // 带文字的不替换内容
  })
  test("开关：只差一个取值的两个组合 → 单个切换，点击区域是整个开关", () => {
    const k = kind(".x-sw")!
    expect(k.mode).toBe("toggle")
    expect(k.item).toBe(".x-switch.x-opt")
    expect(k.from[0]).toContain("value off / on")
  })
  test("不是状态词的差异不算（按钮的主次）；禁用项不算选中态", () => {
    expect(ix.kinds.some((k) => k.target.includes("btn"))).toBe(false)
    expect(kind(".x-t")?.on.classes).toEqual(["x-on"])
  })
  test("聚焦态：定格聚焦类给原生输入框聚焦时用", () => {
    expect(ix.focus).toEqual([{ component: "input", target: ".x-input", classes: ["x-foc"] }])
  })
  test("片段里没有原生控件：登记输入类组件，加外观重置（不带颜色）", () => {
    expect(ix.nativeForms).toBe(false)
    expect(ix.inputs).toEqual([{ component: "input", name: "输入框 Input", root: "x-input-box" }, { component: "input", name: "输入框 Input", root: "x-input" }])
    const css = inputResetCss(ix, "x-root")
    expect(css).toContain(":where(.x-root)")
    expect(css).toContain("background:transparent")
    expect(css).not.toMatch(/#[0-9a-f]{3}|rgb|var\(--/i)
  })
  test("片段里已有原生控件的设计系统：不加重置、不要求", () => {
    const native = comp("input", "输入框", "Input", `<label class="field"><input type="text" placeholder="请输入"></label>`)
    const n = computeInteractions([native, checkbox], { prefix: "y" })
    expect(n.nativeForms).toBe(true)
    expect(n.inputs).toEqual([])
    expect(inputResetCss(n, "y-root")).toBe("")
  })
  test("算不出（没有「关」的样子）就不写", () => {
    const only = comp("chip", "标签", "Chip", `<div class="g"><span class="c on">A</span><span class="c on">B</span></div>`)
    expect(computeInteractions([only], { prefix: "z" }).kinds).toEqual([])
  })
})

describe("浏览器自带的输入指示器", () => {
  test("日期类自带日历图标透明铺满（仍可点开日历）；数字上下按钮、搜索清除按钮隐藏；不带颜色值", () => {
    const css = inputResetCss({ ...ix, nativeForms: false, inputs: ix.inputs.length ? ix.inputs : [{ components: ["input"], box: [["x-input"]] }] as never }, "x-root")
    expect(css).toMatch(/input\[type=date\][^{]*\)::-webkit-calendar-picker-indicator\{position:absolute;inset:0[^}]*opacity:0;cursor:pointer/)
    for (const t of ["time", "datetime-local", "month", "week"]) expect(css).toContain(`input[type=${t}]`)
    expect(css).toContain("::-webkit-inner-spin-button")
    expect(css).toContain("::-webkit-search-cancel-button")
    expect(css).not.toMatch(/#[0-9a-f]{3}|\brgba?\(|var\(--/i)
  })
  test("片段本身是原生控件的设计系统不产出", () => {
    expect(inputResetCss({ ...ix, nativeForms: true }, "x-root")).toBe("")
  })
})

describe("选项悬停只作用于指示器", () => {
  test("选项类条目：点击区域是带文字的选项、目标是不带文字的指示器；页签这类带文字的目标不算", () => {
    expect(optionKinds(ix).map((k) => k.target).sort()).toEqual([".x-check", ".x-radio", ".x-sw"])
  })
  test("设计系统没定义悬停：悬停 / 按下加在指示器上，选项本身不加底色；焦点框用 currentColor", () => {
    const css = optionFeedbackCss(ix, ".x-opt{cursor:pointer}\n", "x")
    expect(css).toContain(":hover .x-check:where(")
    expect(css).toContain(":active .x-sw:where(")
    expect(css).toContain(".x-radio:focus-visible{outline:2px solid currentColor")
    expect(css).toContain("currentColor 8%")
    // 每条规则作用的元素（最后一段）都是指示器，不是选项
    for (const r of css.split("\n").filter((l) => l.includes("{")))
      for (const one of r.split("{")[0].split(/,(?![^(]*\))/)) expect(one.trim().split(/\s+/).pop()).toMatch(/^\.x-(check|radio|sw)/)
    expect(css).not.toMatch(/#[0-9a-f]{3}|\brgba?\(|var\(--/i)
  })
  test("设计系统已定义悬停（选项或指示器）就不产出悬停；定义了聚焦就不产出焦点框", () => {
    const css = optionFeedbackCss(ix, ".x-opt:hover .x-check{border-color:var(--c)}\n.x-sw:focus-visible{outline:1px solid var(--c)}\n", "x")
    expect(css).not.toContain(".x-check:where")
    expect(css).toContain(":hover .x-radio")
    expect(css).not.toContain(".x-sw:focus-visible{outline:2px")
  })
})

describe("构建：Agent 包带对照表和交互脚本", () => {
  const src = loadSource(path.join(import.meta.dir, "fixtures/gts/source"))
  const out = build(src, { version: "1.0.0" }).files
  test("interactions.json、<前缀>-interact.js、SKILL.md 复制和引入脚本", () => {
    expect(out.has("agent/components/interactions.json")).toBe(true)
    const js = out.get("agent/components/gts-interact.js")!
    expect(js.split("\n")[0]).toBe("/* GTS 设计系统 1.0.0 · 交互脚本 */")
    expect(js).not.toContain("__DATA__")
    const skill = out.get("agent/SKILL.md")!
    expect(out.get("agent/scripts/ds.mjs")!).toContain('"components/gts-interact.js"')
    expect(skill).toContain("这些点一下就能用，不用自己写：")
    expect(skill).toContain("只切换 `hidden` 或设计系统已有的类名")
  })
})

// ---------------------------------------------------------------- 自检和脚本行为（要 node 和浏览器）
const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-ix-"))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))
const SYS: Source = (() => {
  const s = loadSource(path.join(import.meta.dir, "fixtures/gts/source"))
  return { ...s, components: ALL.map((data) => ({ data, file: `components/组件/${data.id}/component.json`, dir: "" })) } as unknown as Source
})()
const pkg = path.join(tmp, "pkg")
for (const [p, s] of build(SYS, { version: "1.0.0" }).files) if (p.startsWith("agent/")) { const f = path.join(pkg, p.slice(6)); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, s) }
const P = "gts"
const page = (body: string, script = true) => `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="pkg/tokens/tokens.css"><link rel="stylesheet" href="pkg/components/${P}.css">
${script ? `<script src="pkg/components/${P}-interact.js"></script>` : ""}</head><body class="${P}-root">${body}</body></html>`
const check = (name: string, html: string) => {
  const f = path.join(tmp, name)
  writeFileSync(f, html)
  return spawnSync("node", [path.join(pkg, "scripts/check.mjs"), f], { encoding: "utf8", env: { ...process.env, DS_CHECK_LAYOUT: "0" } }).stdout
}

describe("自检", () => {
  test("输入类组件里没有原生控件 → 错误；放了 input 就通过", () => {
    const fake = `<div class="${P}-input-box"><div class="${P}-input"><span class="${P}-ph">请输入</span></div></div>`
    expect(check("a.html", page(fake))).toContain("没有原生 input")
    expect(check("b.html", page(`<div class="${P}-input-box"><div class="${P}-input"><input placeholder="请输入"></div></div>`))).not.toContain("没有原生 input")
    // 别的组件片段里自带的输入框外观（如分页的每页条数）不要求原生控件；单独放的、或输入框组件自己的仍要
    const pager = `<div data-ds-component="pagination" class="${P}-pager"><span>1</span><span class="${P}-input"><span>10 条/页</span></span></div>`
    expect(check("c.html", page(pager))).not.toContain("没有原生 input")
    expect(check("d.html", page(`<div data-ds-component="input" class="${P}-input-box"><div class="${P}-input"><span>请输入</span></div></div>`))).toContain("没有原生 input")
  })
  test("页面给整个选项加悬停底色 → 提醒；只给指示器加不提醒", () => {
    const body = `<span class="${P}-opt"><span class="${P}-check"></span>A</span>`
    const style = (css: string) => page(body).replace("</head>", `<style>${css}</style></head>`)
    expect(check("e.html", style(`.page-x .${P}-opt:hover{box-shadow:inset 0 0 0 999px color-mix(in srgb, currentColor 8%, transparent)}`))).toContain("整行变灰")
    expect(check("f.html", style(`.${P}-opt:hover .${P}-check{box-shadow:none}`))).not.toContain("整行变灰")
  })
  test("用了可交互组件却没引入交互脚本 → 错误", () => {
    const body = `<span class="${P}-opt"><span class="${P}-check"></span>A</span>`
    expect(check("c.html", page(body, false))).toContain("没有引入交互脚本")
    expect(check("d.html", page(body))).not.toContain("没有引入交互脚本")
  })
})

describe("交互脚本（无界面浏览器）", async () => {
  const browser = await openBrowser()
  test.skipIf(!browser)("勾选、全选联动与半选、单选互斥、页签、开关、禁用项、原生输入框能输入和聚焦类", async () => {
    const body = `
<div class="${P}-checkbox ${P}-col" id="tree"><span class="${P}-opt" data-ds-all><span class="${P}-check"></span>全部</span>
<span class="${P}-opt"><span class="${P}-check"></span>A</span><span class="${P}-opt"><span class="${P}-check"></span>B</span></div>
<table id="tb"><thead><tr><th><span class="${P}-opt"><span class="${P}-check"></span>全选</span></th></tr></thead>
<tbody><tr><td><span class="${P}-opt"><span class="${P}-check"></span>行 1</span></td></tr><tr><td><span class="${P}-opt"><span class="${P}-check"></span>行 2</span></td></tr></tbody></table>
<table id="nt"><thead><tr><th><input type="checkbox"></th></tr></thead><tbody><tr><td><input type="checkbox"></td></tr><tr><td><input type="checkbox"></td></tr></tbody></table>
<div class="${P}-radio-box"><span class="${P}-opt" id="r1"><span class="${P}-radio ${P}-on"></span>IPv4</span><span class="${P}-opt" id="r2"><span class="${P}-radio"></span>IPv6</span></div>
<div class="${P}-tabs"><span class="${P}-t ${P}-on" id="t1">概览</span><span class="${P}-t" id="t2">性能</span><span class="${P}-t ${P}-dis" id="t3">日志</span></div>
<span class="${P}-switch ${P}-opt" id="sw"><span class="${P}-sw"></span>自动告警</span>
<div role="radiogroup"><span class="${P}-switch ${P}-opt" id="g1"><span class="${P}-sw ${P}-on"></span>按量</span><span class="${P}-switch ${P}-opt" id="g2"><span class="${P}-sw"></span>包年</span></div>
<div class="${P}-input-box"><div class="${P}-input" id="box"><input id="in" placeholder="请输入"></div></div>`
    writeFileSync(path.join(tmp, "page.html"), page(body))
    const p = (await browser!.newPage()) as unknown as import("playwright-core").Page
    await p.goto("file://" + path.join(tmp, "page.html"))
    const cls = (sel: string) => p.$eval(sel, (e) => e.className)
    const checks = (sel: string) => p.$$eval(`${sel} .${P}-check`, (l) => l.map((e) => e.className.replace(/\s+/g, " ").trim()))
    // 子项部分勾选 → 全选项半选；全部勾选 → 全选项勾选；点全选 → 子项跟着变
    await p.click(`#tree .${P}-opt:nth-of-type(2)`)
    expect(await checks("#tree")).toEqual([`${P}-check ${P}-half`, `${P}-check ${P}-on`, `${P}-check`])
    expect(await p.$eval(`#tree .${P}-opt:nth-of-type(2) .${P}-check`, (e) => e.innerHTML)).toContain("<svg")
    await p.click(`#tree .${P}-opt:nth-of-type(3)`)
    expect((await checks("#tree"))[0]).toBe(`${P}-check ${P}-on`)
    await p.click(`#tree .${P}-opt:nth-of-type(1)`)
    expect(await checks("#tree")).toEqual([`${P}-check`, `${P}-check`, `${P}-check`])
    // 表头复选控制本表各行
    await p.click(`#tb th .${P}-opt`)
    expect(await checks("#tb")).toEqual([`${P}-check ${P}-on`, `${P}-check ${P}-on`, `${P}-check ${P}-on`])
    await p.click(`#tb tbody tr:nth-child(1) .${P}-opt`)
    expect((await checks("#tb"))[0]).toBe(`${P}-check ${P}-half`)
    // 原生 checkbox 全选
    await p.click("#nt th input")
    expect(await p.$$eval("#nt tbody input", (l) => l.map((e) => (e as HTMLInputElement).checked))).toEqual([true, true])
    await p.click("#nt tbody tr:nth-child(2) input")
    expect(await p.$eval("#nt th input", (e) => [(e as HTMLInputElement).checked, (e as HTMLInputElement).indeterminate])).toEqual([false, true])
    // 单选互斥
    await p.click("#r2")
    expect([await cls(`#r1 .${P}-radio`), await cls(`#r2 .${P}-radio`)]).toEqual([`${P}-radio`, `${P}-radio ${P}-on`])
    // 页签；禁用的不响应
    await p.click("#t2")
    expect([await cls("#t1"), await cls("#t2")]).toEqual([`${P}-t`, `${P}-t ${P}-on`])
    await p.click("#t3")
    expect(await cls("#t3")).toBe(`${P}-t ${P}-dis`)
    // 开关：点文字也能切
    await p.click("#sw")
    expect(await cls(`#sw .${P}-sw`)).toBe(`${P}-sw ${P}-on`)
    await p.click("#sw")
    expect(await cls(`#sw .${P}-sw`)).toBe(`${P}-sw`)
    // 「切换」类的独立选项放进 role="radiogroup"：组内互斥（预览只画单个选项的单选框就是这种情况）
    await p.click("#g2")
    expect([await cls(`#g1 .${P}-sw`), await cls(`#g2 .${P}-sw`)]).toEqual([`${P}-sw`, `${P}-sw ${P}-on`])
    await p.click("#g2")
    expect(await cls(`#g2 .${P}-sw`)).toBe(`${P}-sw ${P}-on`)
    // 能输入；聚焦时外观加聚焦类
    await p.click("#in")
    await p.keyboard.type("10.0.0.1")
    expect(await p.$eval("#in", (e) => (e as HTMLInputElement).value)).toBe("10.0.0.1")
    expect(await cls("#box")).toContain(`${P}-foc`)
    // 外观重置：透明背景、无边框
    expect(await p.$eval("#in", (e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).borderTopWidth])).toEqual(["rgba(0, 0, 0, 0)", "0px"])
    // 悬停选项（放在宽栅格里）：只有指示器有反馈，选项本身没有底色
    await p.setContent(page(`<div style="display:grid;grid-template-columns:1fr"><span class="${P}-opt" id="ho"><span class="${P}-check" id="hc"></span>宽栅格里的选项</span></div>`).replace(/href="pkg/g, `href="file://${pkg}`).replace(/src="pkg/g, `src="file://${pkg}`))
    await p.hover("#ho")
    expect(await p.$eval("#hc", (e) => getComputedStyle(e).boxShadow)).toContain("inset")
    expect(await p.$eval("#ho", (e) => [getComputedStyle(e).boxShadow, getComputedStyle(e).backgroundColor])).toEqual(["none", "rgba(0, 0, 0, 0)"])
    await p.close()
    await browser!.close()
  }, 30000)
})
