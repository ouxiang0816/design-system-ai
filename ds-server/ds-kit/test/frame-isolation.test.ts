// 网站框架稳定，设计系统只是数据：数据里的全局样式（Tailwind 的 *{padding:0;border:0}、html/body 底色 / 高度 / 滚动）
// 不能改变预览页的框架（切换条、预览区边距、白底）。见转化 Skill 失败案例 11。
import { describe, expect, test } from "bun:test"
import path from "node:path"
import { componentGalleryHtml, componentPreviewHtml, findChromium, loadSource, openBrowser } from "../src/core/index.ts"

const exe = findChromium()
const HOSTILE = [
  { selector: "*,::before,::after", declarations: [{ prop: "margin", value: "0" }, { prop: "padding", value: "0" }, { prop: "border", value: "0 solid" }, { prop: "font", value: "inherit" }] },
  { selector: "html,body", declarations: [{ prop: "background", value: "rgb(200 0 0)" }, { prop: "overflow", value: "hidden" }, { prop: "min-height", value: "900px" }, { prop: "margin", value: "30px" }] },
  { selector: "div", declarations: [{ prop: "display", value: "flex" }, { prop: "padding", value: "0" }, { prop: "background", value: "rgb(0 200 0)" }] },
  { selector: "label,select", declarations: [{ prop: "display", value: "none" }] },
]

describe.if(!!exe)("预览页框架不受设计系统全局样式影响", () => {
  test("组件预览：切换条外观、预览区边距、白底和没有全局样式时完全一样", async () => {
    const { chromium } = await import("playwright-core")
    const src = loadSource(path.join(import.meta.dir, "fixtures/gts/source"))
    const c = src.components.find((x) => x.data.id === "button")!.data
    const hostile = { ...src, styles: { ...src.styles!, rules: [...HOSTILE, ...(src.styles?.rules ?? [])] } }
    const b = (await openBrowser())! as unknown as Awaited<ReturnType<typeof chromium.launch>>
    const p = await b.newPage({ viewport: { width: 800, height: 600 } })
    const measure = async (html: string) => {
      await p.setContent(html)
      return p.evaluate(() => {
        const h = document.getElementById("ds-switch")!, bar = h.shadowRoot!.querySelector(".bar")!, s = document.getElementById("ds-stage")!
        const cs = getComputedStyle(bar), ss = getComputedStyle(s), bs = getComputedStyle(document.body)
        return { barH: h.getBoundingClientRect().height, barTop: h.getBoundingClientRect().top, pad: cs.padding, line: cs.borderBottom, selects: h.shadowRoot!.querySelectorAll("select").length,
          selectH: (h.shadowRoot!.querySelector("select") as HTMLElement).getBoundingClientRect().height, stagePad: ss.padding, bodyBg: bs.backgroundColor, bodyMargin: bs.margin, overflow: bs.overflow }
      })
    }
    const clean = await measure(componentPreviewHtml(c, src))
    const dirty = await measure(componentPreviewHtml(c, hostile))
    expect(dirty).toEqual(clean)
    expect(clean.bodyBg).toBe("rgb(255, 255, 255)")
    // 待确认修改里的平铺页：说明文字和间距也不受影响
    const cap = async (html: string) => { await p.setContent(html); return p.evaluate(() => { const g = document.getElementById("ds-gallery")!, c = g.querySelector(".ds-cap")!; return [getComputedStyle(g).padding, getComputedStyle(c).fontSize, getComputedStyle(c).marginBottom, getComputedStyle(document.body).backgroundColor] }) }
    const key = [c.props.map((x) => `${x.key}=${x.default}`), `${c.states.key}=${c.states.default}`].flat().join("&")
    expect(await cap(componentGalleryHtml(c, hostile, [key]))).toEqual(await cap(componentGalleryHtml(c, src, [key])))
    await b.close()
  })
})

// 切换条只列真有组合的取值，选了就有反应（失败案例 12：鸿蒙右键菜单只有默认组合，却列出了悬停、聚焦……，选了没反应）
describe.if(!!exe)("预览切换条", () => {
  test("没有组合的状态不列；换变体时当前状态没有组合，就落到这个变体下最接近的组合", async () => {
    const { chromium } = await import("playwright-core")
    const src = loadSource(path.join(import.meta.dir, "fixtures/gts/source"))
    const c = structuredClone(src.components.find((x) => x.data.id === "button")!.data)
    c.exclude = [{ when: { state: "hover" }, why: "外观和默认一样" }, { when: { variant: "icon", state: "loading" }, why: "图标按钮没有加载态" }]
    const b = (await openBrowser())! as unknown as Awaited<ReturnType<typeof chromium.launch>>
    const p = await b.newPage()
    await p.setContent(componentPreviewHtml(c, src))
    const ui = () => p.evaluate(() => {
      const r = document.getElementById("ds-switch")!.shadowRoot!, [v, s] = [...r.querySelectorAll("select")] as HTMLSelectElement[]
      return { variant: v.value, state: s.value, states: [...s.options].filter((o) => !o.hidden).map((o) => o.value), hash: location.hash }
    })
    const pick = (i: number, value: string) => p.evaluate(([i, value]) => {
      const s = document.getElementById("ds-switch")!.shadowRoot!.querySelectorAll("select")[i as number] as HTMLSelectElement
      s.value = value as string; s.dispatchEvent(new Event("change"))
    }, [i, value])
    expect((await ui()).states).toEqual(["default", "pressed", "disabled", "loading"])
    await pick(1, "loading")
    expect(await ui()).toMatchObject({ variant: "primary", state: "loading" })
    await pick(0, "icon")   // icon 没有 loading：变体照换，状态落到 icon 下最接近的（默认）
    expect(await ui()).toMatchObject({ variant: "icon", state: "default", states: ["default", "pressed", "disabled"] })
    await b.close()
  })
})
