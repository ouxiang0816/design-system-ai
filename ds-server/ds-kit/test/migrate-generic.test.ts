// 导出（export-v6 / migrate-v6）的三条通用规则，用自带的小样例验证，不依赖任何具体规范的工作目录：
//  1. 预览定格规则（[data-pv-hover]…）：组件标记里没有这个属性时去掉（包括 :not([data-pv-…]) 的写法）；标记里有时保留
//  2. 公共规则挪进基础样式后保持原来的覆盖关系：按组件真实标记判断两条规则是否作用在同一元素；
//     加重分量会推翻后面本该赢的规则时，改为在组件里按原顺序复制一份，复制的规则只作用于本组件、分量不变
//  3. 页面骨架里的组件写法改为组件节点（预览外框 pv-* 剥掉后按根元素专属类识别；标记完全一致时用该组合）
//  4. 预览外框（只包着一个组件的 pv-* 元素）在给 Agent 的片段和骨架里去掉，组件预览照旧
//  5. 网站上的 Pattern 都要有骨架：README「来源 Pattern」或名字对应；没有骨架的写进导入报告；局部样例（没有内容区）也能做骨架
import { describe, expect, test } from "bun:test"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { migrateV6 } from "../src/migrate/v6.ts"
import { loadSource, renderPattern, validateSource } from "../src/core/index.ts"
import { contextOf } from "../src/core/validate.ts"
import { unframe } from "../src/core/render.ts"
import { build } from "../src/build/build.ts"

const W = mkdtempSync(path.join(os.tmpdir(), "dskit-generic-"))
const put = (rel: string, data: unknown) => {
  const p = path.join(W, rel)
  mkdirSync(path.dirname(p), { recursive: true })
  writeFileSync(p, typeof data === "string" ? data : JSON.stringify(data))
}
put("_trace/agent.json", { id: "t", name: "测试", short: "t", summary: "测试设计系统" })
put("data/token.json", { color: { groups: [{ id: "base", label: "基础", tokens: [{ name: "c-text", token: "--c-text", value: "#111111" }, { name: "c-mute", token: "--c-mute", value: "#777777" }] }] } })
put("data/components/index.json", { groups: ["组"], items: ["组/Chip/spec.json", "组/Bar/spec.json", "组/Pill/spec.json", "组/Gal/spec.json", "组/Solo/spec.json", "组/Grid/spec.json"] })
for (const [en, title] of [["Chip", "标签"], ["Bar", "顶栏"], ["Pill", "胶囊"], ["Gal", "画廊"], ["Solo", "单格"], ["Grid", "栅格表"]]) put(`data/components/组/${en}/spec.json`, { title, summary: title })
// Chip：标记里没有 data-pv-*；图标同时带 chip-icon 和公共的 icon 类
put("_trace/preview.src/Chip.json", { component: "组/Chip", default: {}, html: '<span class="chip"><i class="chip-icon icon"></i>标签</span>' })
// Bar：外面套着预览外框（只有 pv- 类）；里面用到 wrap / icon
put("_trace/preview.src/Bar.json", { component: "组/Bar", default: {}, html: '<div class="pv-frame"><header class="bar wrap"><i class="icon"></i>产品</header></div>' })
// Pill：标记里带 data-pv-focus（从打包好的预览读回来的那种）
put("_trace/preview.src/Pill.json", { component: "组/Pill", default: {}, html: '<button class="pill wrap wrap--x" data-pv-focus=""><i class="icon"></i>胶囊</button>' })
// Gal：预览写成两格画廊（每格一种类型，cap 是类型名）；Solo：只有一格
put("_trace/preview.src/Gal.json", { component: "组/Gal", default: {}, html: '<div class="gal pv-gallery"><div class="pv-item grow"><span class="cap">圆点式</span><div class="gal-dots">A</div></div><div class="pv-item grow"><span class="cap">线段式 · 指示线宽 80px</span><div class="gal-bars">B</div></div></div>' })
put("_trace/preview.src/Solo.json", { component: "组/Solo", default: {}, html: '<div class="solo pv-gallery"><div class="pv-item grow"><span class="cap">基础对话框 · 遮罩 · shadow-6</span><div class="solo-mask"><div class="solo-body">内容</div></div></div></div>' })
// Grid：基础样式里已有 .grid 规则、骨架也用 t-grid，预览却另画了一套（gridish）
put("_trace/preview.src/Grid.json", { component: "组/Grid", default: {}, html: '<div class="gridish"><span class="gridish-cell">x</span></div>' })
put("data/preview.css", [
  "html,body{margin:0;overflow:hidden}",                       // 预览页禁止整页滚动：不进基础样式
  ".chip{color:var(--c-text)}",
  ".chip-icon{color:var(--c-mute)}",
  ".icon{display:inline-block;color:currentColor}",            // 公共规则，源里排在 .chip-icon 后面、盖过它
  ".pv-frame{max-width:720px}",
  ".grid{display:table}", ".grid td{padding:4px}", ".gridish{display:grid}", ".gridish-cell{padding:4px}",
  ".pv-gallery{display:flex}", ".pv-item{display:flex}", ".cap{font-size:12px}", ".gal{display:block}", ".gal-dots{color:var(--c-text)}", ".gal-bars{color:var(--c-text)}", ".solo{display:block}", ".solo-mask{display:flex}", ".solo-body{display:block}",                                   // 预览外框（只在预览里摆放）
  ".bar{display:flex}",
  ".bar .icon{width:10px}",
  ".wrap .icon{width:14px}",                                     // 公共规则，排在 .bar .icon 后面
  ".wrap--x .icon{width:12px}",                                  // Pill 自己的，更后面，源里赢 .wrap .icon
  ".pill{border:0}",
  ".pill:focus{outline:1px solid var(--c-text)}",
  ".pill[data-pv-focus]{outline:1px solid var(--c-text)}",       // 标记里有 data-pv-focus：保留
  ".chip:hover{color:var(--c-mute)}",
  ".chip[data-pv-hover]{color:var(--c-mute)}",                   // 标记里没有 data-pv-hover：去掉
  ".chip:not([data-pv-hover]) .chip-icon{opacity:1}",           // 同上（:not 里的也算）
].join("\n"))
put("_agent/README.md", "# 测试\n")
put("_agent/patterns/p/README.md", "# 测试页骨架\n适用：测试\n## 结构\n1. 顶栏\n## 规则\n- 无\n")
put("_agent/patterns/p/template.html", '<!doctype html><html><body><div class="t-app"><header class="t-bar t-wrap"><i class="t-icon"></i>产品</header><div class="t-main"><table class="t-grid"><tr><td>1</td></tr></table></div></div></body></html>')
put("_agent/components.extra.css", ".t-app{display:block}.t-main{display:block}")

const out = path.join(W, "out", "source")
const report = migrateV6(W, out, undefined, { specName: "测试规范" }) as { exceptions: { component: string; kind: string; detail: string }[] }
const read = (rel: string) => JSON.parse(readFileSync(path.join(out, rel), "utf8"))
const base = read("styles/base.json").rules.map((r: { selector: string }) => r.selector) as string[]
const rulesOf = (id: string) => read(`components/组/${id}/component.json`).styles.rules.map((r: { selector: string }) => r.selector) as string[]

describe("预览页的整页禁止滚动", () => {
  test("html / body 上的 overflow:hidden 不进基础样式，同一条规则里的其他声明照留，并写进报告", () => {
    const rules = read("styles/base.json").rules as { selector: string; declarations: { prop: string; value: string }[] }[]
    const doc = rules.filter((r) => r.selector.split(",").every((x) => /^(html|body)$/.test(x.trim())))
    expect(doc.length).toBeGreaterThan(0)
    expect(doc.flatMap((r) => r.declarations.map((d) => d.prop))).not.toContain("overflow")
    expect(doc.flatMap((r) => r.declarations.map((d) => `${d.prop}:${d.value}`))).toContain("margin:0")
    expect((report as unknown as { scrollLocksDropped?: string[] }).scrollLocksDropped).toEqual(["html{overflow:hidden}", "body{overflow:hidden}"])
  })
})

describe("预览画廊（12-21）", () => {
  const txt = (id: string) => JSON.stringify(read(`components/组/${id}/component.json`))
  test("多格画廊：每格一种类型，cap 作类型名；外壳和格标题不进片段，报告里记一笔", () => {
    const c = read("components/组/gal/component.json")
    const v = c.props.find((p: { key: string }) => p.key === "variant")
    expect(v.values.map((x: { label: string }) => x.label)).toEqual(["圆点式", "线段式 · 指示线宽 80px"])
    expect(txt("gal")).not.toMatch(/pv-item|pv-gallery|class=\\"cap\\"/)
    expect(txt("gal")).toContain("gal-dots")
    expect(txt("gal")).toContain("gal-bars")
    expect(report.exceptions.some((e) => e.component === "Gal" && e.kind === "拆开预览画廊")).toBe(true)
  })
  test("一格：只去外壳，格标题不进片段", () => {
    expect(txt("solo")).not.toMatch(/pv-item|pv-gallery|shadow-6/)
    expect(txt("solo")).toContain("solo-body")
    expect(report.exceptions.some((e) => e.component === "Solo" && e.kind === "去掉预览外壳")).toBe(true)
  })
})

describe("片段和骨架不是同一套写法（12-21，只报告）", () => {
  test("基础样式有 .grid、骨架用 t-grid、预览片段没用 → 报告；Bar 片段用了 .bar → 不报", () => {
    const hits = report.exceptions.filter((e) => e.kind === "片段和骨架不是同一套写法")
    expect(hits.map((e) => e.component)).toEqual(["Grid"])
    expect(hits[0].detail).toContain(".grid")
  })
})

describe("预览定格规则", () => {
  test("标记里没有的 data-pv 属性：规则去掉，原来的 :hover 保留", () => {
    const all = [...base, ...rulesOf("chip"), ...rulesOf("bar"), ...rulesOf("pill")]
    expect(all.some((s) => s.includes("data-pv-hover"))).toBe(false)
    expect(all.some((s) => s.includes(".chip:hover"))).toBe(true)
    expect(report.exceptions.some((e) => e.kind === "去掉预览专用规则")).toBe(true)
  })
  test("标记里有的 data-pv 属性：规则保留", () => {
    expect(rulesOf("pill").some((s) => s.includes("[data-pv-focus]"))).toBe(true)
  })
})

describe("公共规则的覆盖关系", () => {
  test("选择器不共用类、但作用在同一元素上（.chip-icon 和 .icon 在同一个 <i> 上）：识别为相争，后面的公共规则加重分量保持胜出", () => {
    expect(base).toContain(".icon.icon")
    expect(rulesOf("chip")).toContain(".chip-icon")
  })
  test("加重分量会推翻后面本该赢的规则时不加重，改为复制", () => {
    expect(base).toContain(".wrap .icon")
    expect(base).not.toContain(".wrap .icon.icon")
    const bar = rulesOf("bar")
    const copy = bar.indexOf(":is(.wrap .icon):where(.bar-box, .bar-box *)")
    expect(copy).toBeGreaterThan(bar.indexOf(".bar .icon"))
    expect(rulesOf("pill")).toContain(".wrap--x .icon")
  })
})

describe("页面骨架里的组件", () => {
  test("剥掉预览外框后按根元素专属类识别为组件节点；标记一致时用该组合", () => {
    const p = read("patterns/页面/p/pattern.json")
    const nodes = JSON.stringify(p.layout)
    expect(nodes).toContain('"component":"bar"')
    expect(nodes).not.toContain('class=\\"bar')
    expect(p.meta.componentNodes).toEqual([{ at: "header.bar.wrap", component: "顶栏", combo: "默认", exact: true }])
  })
  test("整包校验没有借用组件类的错误", () => {
    const v = validateSource(loadSource(out))
    const errs = v.errors.filter((e: { code: string }) => e.code.startsWith("PARADIGM_CLASS"))
    expect(errs).toEqual([])
  })
})

describe("预览外框", () => {
  test("只包一个组件的 pv-* 外框去掉，根类挪到组件元素上；外框里没有类的过渡层一起去掉", () => {
    expect(unframe('<div class="header pv-wide"><header class="top">x</header></div>', "header")).toBe('<header class="header top">x</header>')
    expect(unframe('<div class="nav pv-demo"><div><div class="shell"><a>1</a></div></div></div>', "nav")).toBe('<div class="nav shell"><a>1</a></div>')
    expect(unframe('<div class="pv-room"><div class="sel">x</div></div>', "sel-box")).toBe('<div class="sel">x</div>')
    expect(unframe('<div class="g-box"><div class="pv-frame"><b class="g">x</b></div></div>', "g-box")).toBe('<b class="g-box g">x</b>')
  })
  test("不是外框的不动：并排多个示例、带其他属性、带别的类、没有 pv- 类、里面有文字、剥完仍是预览条目", () => {
    for (const h of [
      '<div class="g pv-gallery"><i class="a"></i><i class="b"></i></div>',
      '<div class="g pv-wide" style="width:1px"><i class="a"></i></div>',
      '<div class="g other pv-wide"><i class="a"></i></div>',
      '<div class="g"><i class="a"></i></div>',
      '<div class="g pv-wide">说明<i class="a"></i></div>',
      '<div class="g pv-gallery"><div class="pv-item grow"><span class="cap">说明</span><i class="a"></i></div></div>',
    ]) expect(unframe(h, "g")).toBe(h)
  })
  test("骨架里引用的组件不带预览外框；组件预览照旧带", () => {
    const src = loadSource(out)
    const components = new Map(src.components.map((x: { data: { id: string } }) => [x.data.id, x.data]))
    const html = renderPattern(src.patterns[0].data, { components: components as never, attrs: false })
    expect(html).toContain('<header class="bar-box bar wrap">')
    expect(html).not.toContain("pv-frame")
    expect(read("components/组/bar/component.json").template).toContain("pv-frame")
  })
  test("给 Agent 的片段不带预览外框", () => {
    const files = build(loadSource(out), { version: "0.0.0" }).files as Map<string, string | Uint8Array> | Record<string, string | Uint8Array>
    const get = (k: string) => String(files instanceof Map ? files.get(k) : files[k])
    const snip = get("agent/components/Bar/snippets.html")
    expect(snip).not.toContain("pv-frame")
    expect(snip).toContain('<header data-ds-component="bar" class="t-bar-box t-bar t-wrap">')
  })
})

describe("网站 Pattern 和骨架对应", () => {
  test("没有网站 Pattern 时不报；骨架照旧归「页面」", () => {
    expect(report.exceptions.filter((e) => e.kind === "Pattern 没有骨架")).toEqual([])
    expect(read("patterns/index.json").categories.map((c: { id: string }) => c.id)).toEqual(["页面"])
  })
  test("有分类的网站 Pattern：按来源归类；局部样例整段是内容区；没有骨架的写进报告", () => {
    const W2 = mkdtempSync(path.join(os.tmpdir(), "dskit-generic-pt-"))
    cpSync(W, W2, { recursive: true, filter: (f) => !f.startsWith(path.join(W, "out")) })
    const put2 = (rel: string, data: unknown) => { const f = path.join(W2, rel); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, typeof data === "string" ? data : JSON.stringify(data)) }
    put2("data/patterns/index.json", { groups: ["界面级", "组件级"], items: ["界面级/Page/spec.json", "界面级/Board/spec.json", "组件级/Filter/spec.json"], shortNames: { Page: "测试页", Board: "看板", Filter: "筛选组合" } })
    put2("data/patterns/界面级/Page/spec.json", { name: "Page", title: "测试页" })
    put2("data/patterns/界面级/Board/spec.json", { name: "Board", title: "看板" })
    put2("data/patterns/组件级/Filter/spec.json", { name: "Filter", title: "筛选组合" })
    put2("_agent/patterns/f/README.md", "# 筛选组合骨架\n来源 Pattern：Filter\n适用：筛选\n")
    put2("_agent/patterns/f/template.html", '<!doctype html><html><body><div class="t-filter"><span class="t-chip"><i class="t-chip-icon t-icon"></i>标签</span></div></body></html>')
    put2("_agent/components.extra.css", ".t-app{display:block}.t-main{display:block}.t-filter{display:flex}")
    const out2 = path.join(W2, "out", "source")
    const r2 = migrateV6(W2, out2, undefined, { specName: "测试规范" }) as typeof report
    const rd = (rel: string) => JSON.parse(readFileSync(path.join(out2, rel), "utf8"))
    // 测试页骨架没写来源，名字「测试页」和网站 Pattern 对应上；筛选组合写了来源 → 组件级
    expect(rd("patterns/index.json").categories).toEqual([
      { id: "界面级", label: "界面级", order: 1, items: ["p"] },
      { id: "组件级", label: "组件级", order: 2, items: ["f"] },
    ])
    const f = rd("patterns/组件级/f/pattern.json")
    expect(f.contentArea).toBe("filter")
    expect(f.layout).toMatchObject({ region: "filter", class: "filter", children: [{ component: "chip" }] })
    expect(existsSync(path.join(out2, "patterns/页面"))).toBe(false)
    const miss = r2.exceptions.filter((e) => e.kind === "Pattern 没有骨架")
    expect(miss.length).toBe(1)
    expect(miss[0].detail).toContain("看板（Board）")
    expect(miss[0].detail).not.toContain("测试页")
    // 样例的 system.json 本来就不全（缺 domain），只看和骨架有关的错误
    expect(validateSource(out2).errors.filter((e: { code: string }) => /^(PARADIGM|REF_|ID_FORMAT)/.test(e.code)).map((e: { code: string; message: string }) => `${e.code} ${e.message}`)).toEqual([])
  })
})

describe("逗号分组的选择器", () => {
  test("每一段的第一个类都算组件自己的（.page-tab, .tab 里的 tab 也是）", () => {
    const src = loadSource(out)
    const chip = src.components.find((c: { data: { id: string } }) => c.data.id === "chip")!.data as { styles: { rules: { selector: string }[] } }
    chip.styles.rules.push({ selector: ".chip-x, .chip-y", declarations: [] } as never)
    const ctx = contextOf(src)
    expect(ctx.ownedByOthers.get("chip-x")).toBe("chip")
    expect(ctx.ownedByOthers.get("chip-y")).toBe("chip")
  })
})

describe("Pattern 预览页", () => {
  test("单独打开按设计宽度；放在网站里时宽度跟着格子走，并上报设计宽度和内容高度", () => {
    const files = build(loadSource(out), { version: "0.0.0" }).files as Map<string, string | Uint8Array> | Record<string, string | Uint8Array>
    const keys = files instanceof Map ? [...files.keys()] : Object.keys(files)
    const page = keys.find((k) => k.startsWith("site/patterns/") && k.endsWith(".html"))!
    const html = String(files instanceof Map ? files.get(page) : files[page])
    expect(html).toContain("pvPattern: 1, pvWidth: 1440")
    expect(html).toContain('<body style="width:1440px">')
    expect(html).toContain('if (parent === window) return; document.body.style.width = "auto"')
  })
})
