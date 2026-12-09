import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import {
  addRootAttributes, componentPreviewHtml, componentGalleryHtml, identitiesOf, tagIdentities, CONTENT_END, CONTENT_START, loadSource, openBrowser, patternPreviewHtml,
  prefixClasses, pseudoMap, renderChecks, renderCombo, renderCombos, renderPattern, rootAttributes, rulesCss, tokensCss,
  type Component, type Pattern,
} from "../src/core/index.ts"

const SRC = path.join(import.meta.dir, "fixtures/gts/source")
const V6 = path.resolve(import.meta.dir, "../../04_产出件/设计系统/设计系统v5-Agent版回归/GTS-预览站")
const src = loadSource(SRC)
const comp = (id: string) => structuredClone(src.components.find((c) => c.data.id === id)!.data) as Component
const button = comp("button")
const tabs = comp("tabs")

describe("根元素属性", () => {
  test("data-ds-component 和 Pixso 关联只加在根元素上", () => {
    const x = renderCombo(button, { variant: "primary" })
    expect(x.html.startsWith('<button data-ds-component="button" data-pixso-file-key=')).toBe(true)
    expect(x.html.match(/data-ds-component/g)!.length).toBe(1)
  })
  test("variantMap 生成 data-pixso-variant", () => {
    const c = comp("button")
    c.design!.pixso!.variantMap = { variant: { pixsoProp: "类型", values: { primary: "主要", secondary: "次要" } }, state: { pixsoProp: "状态", values: { hover: "悬停" } } }
    expect(Object.fromEntries(rootAttributes(c, { variant: "primary", state: "hover" }))["data-pixso-variant"]).toBe("类型=主要, 状态=悬停")
    expect(Object.fromEntries(rootAttributes(c, { variant: "text", state: "default" }))["data-pixso-variant"]).toBeUndefined()
  })
  test("没有 Pixso 关联时只有 data-ds-component", () => {
    const c = comp("button")
    delete c.design
    expect(rootAttributes(c, {})).toEqual([["data-ds-component", "button"]])
  })
  test("不重复已有属性；attrs:false 不加", () => {
    expect(addRootAttributes('<a data-x="1" href="#">t</a>', [["data-x", "2"], ["data-y", "3"]])).toBe('<a data-y="3" data-x="1" href="#">t</a>')
    expect(renderCombo(button, {}, { attrs: false }).html).not.toContain("data-ds-component")
  })
})

describe("组合与插槽", () => {
  test("组合数与 v6 一致：Button 25、Tabs 15", () => {
    expect(renderCombos(button).length).toBe(25)
    expect(renderCombos(tabs).length).toBe(15)
  })
  test("缺省维度取默认值", () => {
    expect(renderCombo(button).key).toBe("variant=primary&state=default")
  })
  test("插槽默认值与覆盖", () => {
    const c = comp("button")
    c.template = '<button class="btn">{{slot.text}}</button>'
    c.slots = [{ key: "text", label: "文字", type: "text", default: "默认文字" }]
    expect(renderCombo(c, {}, { attrs: false }).html).toBe('<button class="btn">默认文字</button>')
    expect(renderCombo(c, {}, { slots: { text: "提交" }, attrs: false }).html).toBe('<button class="btn">提交</button>')
  })
  test("被排除的组合报错", () => {
    const c = comp("button")
    c.exclude = [{ when: { variant: "icon", state: "loading" }, why: "测试" }]
    expect(() => renderCombo(c, { variant: "icon", state: "loading" })).toThrow()
  })
})

describe("类名前缀与 CSS", () => {
  test("prefixClasses 给每个类加前缀", () => {
    expect(prefixClasses('<b class="btn  primary"><i class="i"></i></b>', "gts")).toBe('<b class="gts-btn gts-primary"><i class="gts-i"></i></b>')
    expect(prefixClasses('<b class="btn">', undefined)).toBe('<b class="btn">')
  })
  test("rulesCss 选择器同样加前缀", () => {
    expect(rulesCss([{ selector: ".btn.primary:hover", declarations: [{ prop: "color", value: "var(--c)" }] }], { prefix: "gts" })).toBe(".gts-btn.gts-primary:hover{color:var(--c)}\n")
  })
  test("冻结状态类生成真实伪类孪生规则，排除禁用", () => {
    const css = rulesCss([{ selector: ".btn.primary.hover", declarations: [{ prop: "background", value: "var(--h)" }] }], { pseudo: { hover: ":hover" } })
    expect(css).toContain(".btn.primary.hover{background:var(--h)}")
    expect(css).toContain(".btn.primary:where(:not(.disabled):not(.dis):not([disabled])):hover{background:var(--h)}")
  })
  test("不误伤前缀相同的类（hover-x）", () => {
    const css = rulesCss([{ selector: ".btn.hover-x", declarations: [{ prop: "color", value: "red" }] }], { pseudo: { hover: ":hover" } })
    expect(css.trim().split("\n").length).toBe(1)
  })
  test("pseudoMap 从带 interaction 的状态推出冻结类", () => {
    const m = pseudoMap(button)
    for (const v of Object.values(m)) expect([":hover", ":active", ":focus-visible"]).toContain(v)
  })
})

describe("Pattern", () => {
  const pattern: Pattern = {
    $schema: "octo-pattern/1", id: "demo", name: "演示", category: "列表页",
    contentArea: "main",
    layout: {
      region: "page", class: "page", children: [
        { region: "main", tag: "main", class: "main", children: [
          { text: "标题", tag: "h1", class: "title" },
          { repeat: 2, node: { component: "button", props: { variant: "primary" } }, vary: [{}, { props: { variant: "secondary" }, slots: { text: "放弃修改" } }] },
          { html: '<div class="toolbar"><span class="btn">非组件</span></div>' },
        ] },
      ],
    },
    docs: { summary: "演示" },
  } as unknown as Pattern
  const slotted = comp("button")
  slotted.template = '<button class="btn{{#mods}} {{.}}{{/mods}}">{{slot.text}}</button>'
  slotted.slots = [{ key: "text", label: "文字", type: "text", default: "确定" }]
  const components = new Map<string, Component>([...src.components.map((c) => [c.data.id, c.data] as [string, Component]), ["button", slotted]])
  const html = renderPattern(pattern, { components })
  test("内容区注释在 contentArea 区域内", () => {
    const a = html.indexOf(CONTENT_START), b = html.indexOf(CONTENT_END), main = html.indexOf("<main")
    expect(a > main && b > a && html.indexOf("</main>") > b).toBe(true)
  })
  test("关联属性只在组件根上：2 个按钮，原始 HTML 里的 .btn 不打标", () => {
    expect(html.match(/data-ds-component="button"/g)!.length).toBe(2)
    expect(html).toContain('<span class="btn">非组件</span>')
    expect(html).toContain(">放弃修改</button>")
    expect(html).toContain(">确定</button>")
  })
  test("前缀作用到区域、文本、原始 HTML 和组件", () => {
    const h = renderPattern(pattern, { components, prefix: "gts" })
    expect(h).toContain('class="gts-page"')
    expect(h).toContain('class="gts-toolbar"')
    expect(h).toMatch(/class="gts-btn gts-primary/)
  })
  test("引用不存在的组件报错", () => {
    expect(() => renderPattern({ ...pattern, layout: { component: "nope" } } as Pattern, { components })).toThrow()
  })
  test("Pattern 预览页宽度", () => {
    expect(patternPreviewHtml(pattern, src)).toContain('<body style="width:1440px">')
  })
})

describe("组件预览页", () => {
  const html = componentPreviewHtml(button, src)
  test("自包含：Token、基础样式、组件样式、切换栏（不再有「全部组合」网格）", () => {
    expect(html).toContain("--color-brand")
    expect(html).toContain('id="ds-switch"')
    expect(html).not.toContain("ds-cell")
    expect(html).not.toContain("全部组合")
    const data = JSON.parse(html.match(/<script type="application\/json" id="ds-preview-data">([\s\S]*?)<\/script>/)![1])
    expect(data.default).toBe("variant=primary&state=default")
    expect(Object.keys(data.combos).length).toBe(25)
    expect(data.bare).toBeUndefined()
    // 待确认预览用：不显示切换条，由外层 postMessage 切换
    // 指定组合平铺
    const g = componentGalleryHtml(button, src, ["variant=primary&state=default", "variant=secondary&state=hover", "no-such"])
    expect(g.match(/class="ds-cell"/g)!.length).toBe(2)
    expect(g).not.toContain('id="ds-switch"')
    expect(JSON.parse(componentPreviewHtml(button, src, { bare: true }).match(/id="ds-preview-data">([\s\S]*?)<\/script>/)![1]).bare).toBe(true)
  })
})

// ---------------------------------------------------------------- browser
let browser: Awaited<ReturnType<typeof openBrowser>>
beforeAll(async () => { browser = await openBrowser() }, 15000)
afterAll(async () => { await browser?.close() })

describe("浏览器", () => {
  test("渲染检查：夹具 40 个组合都可见、不溢出", async () => {
    if (!browser) return console.warn("跳过：没有浏览器")
    expect(await renderChecks(src, [button, tabs], browser)).toEqual([])
  }, 60000)

  test("渲染检查能发现空组件和溢出", async () => {
    if (!browser) return
    const empty = comp("button")
    empty.template = '<span class="btn"></span>'
    empty.styles.rules = [{ selector: ".btn", declarations: [{ prop: "display", value: "none" }] }]
    const spill = comp("button")
    spill.template = '<span class="btn" style="display:block;width:var(--size-icon-md)"><span style="display:block;width:calc(var(--size-icon-md) * 100)">x</span></span>'
    // 内容撑出组件自身边界才算溢出
    const codes = (await renderChecks(src, [empty, spill], browser)).map((i) => i.code)
    expect(codes).toContain("RENDER_EMPTY")
    expect(codes).toContain("RENDER_OVERFLOW")
  }, 60000)

  test("渲染检查：舞台跟着组件宽度放大（760px 顶部导航这类固定宽组件不报溢出）", async () => {
    if (!browser) return
    const wide = comp("button")
    wide.styles.rules = [...wide.styles.rules, { selector: ".btn", declarations: [{ prop: "display", value: "block" }, { prop: "width", value: "calc(var(--size-icon-md) * 50)" }] }]
    expect(await renderChecks(src, [wide], browser)).toEqual([])
  }, 60000)

  test("没有浏览器时报 RENDER_SKIPPED", async () => {
    const old = process.env.PLAYWRIGHT_BROWSERS_PATH
    process.env.PLAYWRIGHT_BROWSERS_PATH = "/nonexistent"
    try {
      expect((await renderChecks(src, [button])).map((i) => i.code)).toEqual(["RENDER_SKIPPED"])
    } finally {
      if (old === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH
      else process.env.PLAYWRIGHT_BROWSERS_PATH = old
    }
  })

  test("像素对比：Button、Tabs 全部组合与 v6 逐像素一致", async () => {
    if (!browser || !existsSync(V6)) return console.warn("跳过：没有浏览器或 v6 基线")
    const { PNG } = await import("pngjs")
    const pixelmatch = (await import("pixelmatch")).default
    const read = (p: string) => readFileSync(path.join(V6, p), "utf8")
    const v6Css = read("data/token.css") + read("data/preview.css")
    const base = tokensCss(src.tokens!, src.system?.themes) + rulesCss(src.styles?.rules ?? [])
    const page = (await (browser as any).newPage({ viewport: { width: 900, height: 400 }, deviceScaleFactor: 2 })) as any
    const shot = async (css: string, html: string) => {
      await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div id="stage" style="display:inline-block;padding:16px">${html}</div></body></html>`)
      await page.evaluate(() => document.fonts.ready)
      return PNG.sync.read(await page.locator("#stage").screenshot())
    }
    const bad: string[] = []
    let n = 0
    for (const [en, c] of [["Button", button], ["Tabs", tabs]] as const) {
      const v6 = JSON.parse(read(`_trace/preview.src/${en}.json`)) as { renders: { when: Record<string, string>; html: string }[] }
      const mine = Object.fromEntries(renderCombos(c).map((x) => [x.key, x.html]))
      const css = base + rulesCss(c.styles.rules)
      for (const r of v6.renders) {
        const key = Object.entries(r.when).map(([k, v]) => `${k}=${v}`).join("&")
        n++
        if (!mine[key]) { bad.push(`${en} ${key} 缺失`); continue }
        const a = await shot(v6Css, r.html), b = await shot(css, mine[key])
        if (a.width !== b.width || a.height !== b.height) { bad.push(`${en} ${key} 尺寸 ${a.width}x${a.height} ≠ ${b.width}x${b.height}`); continue }
        const d = pixelmatch(a.data, b.data, undefined, a.width, a.height, { threshold: 0 })
        if (d) bad.push(`${en} ${key} 差 ${d} 像素`)
      }
    }
    await page.close()
    expect(n).toBe(40)
    expect(bad).toEqual([])
  }, 120000)
})

describe("识别类（identityClass）", () => {
  const linked = () => {
    const c = comp("button")
    c.design!.pixso!.identityClass = "btn"
    return c
  }
  const ids = () => identitiesOf([linked()])
  test("嵌套在别的组件里的按钮被打上 Button 关联属性", () => {
    const host = comp("tabs")
    host.template = '<div class="seg"><button class="btn primary">确定</button></div>'
    const html = renderCombo(host, {}, { identities: ids() }).html
    expect(html).toContain('<button data-ds-component="button" data-pixso-file-key="ktaB_h0CgSfZUkSOoPua7Q"')
    expect(html.startsWith('<div data-ds-component="tabs"')).toBe(true)
  })
  test("别的组件的根（自己没关联 Pixso）：保留自己的 data-ds-component，补上 Button 的 data-pixso-*", () => {
    const h = tagIdentities('<button data-ds-component="dropdown" class="btn">x</button>', ids())
    expect(h).toStartWith('<button data-ds-component="dropdown" data-pixso-file-key="ktaB_h0CgSfZUkSOoPua7Q" data-pixso-node-id="2:820"')
    expect(h).not.toContain('data-ds-component="button"')
  })
  test("自己关联了 Pixso 的根元素不动", () => {
    const h = '<button data-ds-component="dropdown" data-pixso-node-id="9:9" class="btn">x</button>'
    expect(tagIdentities(h, ids())).toBe(h)
  })
  test("Pattern 原始 HTML 里的按钮也打标；attrs:false 时不打", () => {
    const p = { $schema: "octo-pattern/1", id: "x", name: "x", category: "x", contentArea: "m", layout: { region: "m", children: [{ html: '<div class="toolbar"><button class="btn primary">新建</button></div>' }] }, docs: { summary: "x" } } as unknown as Pattern
    const components = new Map(src.components.map((c) => [c.data.id, c.data]))
    expect(renderPattern(p, { components, identities: ids() })).toContain('<button data-ds-component="button"')
    expect(renderPattern(p, { components, identities: ids(), attrs: false })).not.toContain("data-ds-component")
  })
})
