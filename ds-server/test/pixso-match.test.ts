// 设计系统网站「关联设计组件」的匹配逻辑（resources/design-system-kit/site/pixso-match.js）：名称归一、保留已有关联、过滤噪音。
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"

const src = readFileSync(path.resolve(import.meta.dir, "../resources/design-system-kit/site/pixso-match.js"), "utf8")
const win: Record<string, any> = {}
new Function("window", src)(win)
const PM = win.PixsoMatch

const comp = (guid: string, name: string, set?: { nodeId: string; name: string }, category = "基础类") => ({
  node_id: guid,
  name,
  isVariant: !!set,
  containing_frame: { pageName: "Components", name: category, ...(set ? { containingStateGroup: set } : {}) },
  component_key: `k-${guid}`,
  file_key: "F1",
  thumbnail_url: `/static/thumbs/${guid}.png`,
})
const detail = (components: Record<string, unknown>) => JSON.stringify({ content: JSON.stringify({ file_key: "F1", components }) })

test("组件明细：解两次 JSON，组件集按集合分组，普通组件取 / 前首段", () => {
  const { fileKey, cards } = PM.parseLibrary(
    detail({
      "1:1": comp("1:1", "Type=Primary", { nodeId: "1:0", name: "Button" }),
      "1:2": comp("1:2", "Type=Secondary", { nodeId: "1:0", name: "Button" }),
      "2:1": comp("2:1", "Divider/Horizontal"),
    }),
  )
  expect(fileKey).toBe("F1")
  const byName = Object.fromEntries(cards.map((c: any) => [c.name, c]))
  expect(byName.Button.set).toBe(true)
  expect(byName.Button.anchor).toBe("1:0")
  expect(byName.Button.items.length).toBe(2)
  expect(byName.Divider.set).toBe(false)
  expect(byName.Divider.anchor).toBe("2:1")
})

test("噪音条目不出现：. 开头、TUI-SVG、Text-to-UI Icon（含组件集名）", () => {
  const { cards } = PM.parseLibrary(
    detail({
      "3:1": comp("3:1", ".base/Shape"),
      "3:2": comp("3:2", "TUI-SVG/arrow"),
      "3:3": comp("3:3", "Text-to-UI Icon/home"),
      "3:4": comp("3:4", "Size=S", { nodeId: "3:9", name: " .private set" }),
      "3:5": comp("3:5", "Tag"),
    }),
  )
  expect(cards.map((c: any) => c.name)).toEqual(["Tag"])
  expect(PM.NOISE("  TUI-SVG/x")).toBe(true)
  expect(PM.NOISE("Button")).toBe(false)
})

test("名称归一：去空白、不区分大小写，匹配时忽略空格 / 连字符 / 下划线；中英混排加上英文部分", () => {
  expect(PM.norm("  Date   Picker ")).toBe("date picker")
  expect(PM.key("Header Navigation")).toBe("headernavigation")
  expect(PM.key("header-navigation")).toBe("headernavigation")
  expect(PM.key("Header_Navigation")).toBe("headernavigation")
  expect(PM.nameKeys("按钮 Button")).toEqual(["按钮button", "button"])
  expect(PM.nameKeys("Button")).toEqual(["button"])
  expect(PM.nameKeys("按钮")).toEqual(["按钮"])
  expect(PM.localKeys({ name: "Button", zh: "按钮" })).toEqual(["button", "按钮", "按钮button"])
})

test("HeaderNavigation 能匹配「Header Navigation」和「header-navigation」", () => {
  for (const libName of ["Header Navigation", "header-navigation", "HEADER_NAVIGATION"]) {
    const { cards } = PM.parseLibrary(detail({ "7:1": comp("7:1", libName) }))
    const [row] = PM.matchComponents([{ key: "header-navigation", name: "HeaderNavigation", zh: "顶部导航" }], cards, {})
    expect(row.status).toBe("matched")
  }
})

test("按名称匹配：大小写不敏感，中英混排名也能匹配；已有关联保留不覆盖；匹配不上的标出", () => {
  const { cards } = PM.parseLibrary(
    detail({
      "1:1": comp("1:1", "State=Default", { nodeId: "1:0", name: "BUTTON" }),
      "2:1": comp("2:1", "accordion/Basic"),
      "3:1": comp("3:1", "Divider"),
      "4:1": comp("4:1", ".base/Tag"),
    }),
  )
  const local = [
    { key: "basic/button", name: "Button", zh: "按钮" },
    { key: "nav/accordion", name: "按钮 Accordion", zh: "" },
    { key: "basic/divider", name: "Divider", zh: "分割线" },
    { key: "basic/tag", name: "Tag", zh: "标签" },
    { key: "form/select", name: "Select", zh: "选择器" },
  ]
  const existing = { "basic/divider": { designName: "旧分割线", url: "https://x/design/F0?item-id=9:9" } }
  const rows = PM.matchComponents(local, cards, existing)
  const by = Object.fromEntries(rows.map((r: any) => [r.key, r]))
  expect(by["basic/button"].status).toBe("matched")
  expect(by["basic/button"].card.anchor).toBe("1:0")
  expect(by["nav/accordion"].status).toBe("matched")
  expect(by["nav/accordion"].card.name).toBe("accordion")
  expect(by["basic/divider"].status).toBe("kept")
  expect(by["basic/divider"].existing.designName).toBe("旧分割线")
  expect(by["basic/tag"].status).toBe("unmatched") // 只有噪音条目叫 Tag
  expect(by["form/select"].status).toBe("unmatched")
})

test("同名的库组件：组件集优先", () => {
  const { cards } = PM.parseLibrary(
    detail({
      "5:1": comp("5:1", "Input/Plain", undefined, "A类"),
      "6:1": comp("6:1", "Size=M", { nodeId: "6:0", name: "Input" }, "B类"),
    }),
  )
  const [row] = PM.matchComponents([{ key: "input", name: "Input", zh: "输入框" }], cards, {})
  expect(row.card.anchor).toBe("6:0")
})

test("库树：领域 = 第一层分组，叶子带路径，第一层直接是库的归到「其他」", () => {
  const tree = [
    { name: "终端", children: [{ name: "手机", children: [{ id: "a", name: "A 库", fileKey: "FA" }] }, { id: "b", name: "B 库", fileKey: "FB" }] },
    { id: "c", name: "散装库", fileKey: "FC" },
  ]
  const doms = PM.domains(tree)
  expect(doms.map((d: any) => [d.name, d.count])).toEqual([["终端", 2], ["其他", 1]])
  expect(PM.leaves(tree).map((l: any) => [l.id, l.path.join("/")])).toEqual([["a", "终端/手机"], ["b", "终端"], ["c", ""]])
})

test("库树：有 fileKey 的才是库（带 children 也算库），没有 fileKey 的是分组，不含库的分组去掉", () => {
  const tree = [
    { name: "终端", children: [
      { name: "手机", children: [{ id: "a", name: "A 库", fileKey: "FA", children: [] }] },
      { id: "b", name: "B 库", fileKey: "FB", children: [{ name: "版本说明", children: [] }] },
      { name: "空分组", children: [{ name: "更空", children: [] }] },
      { name: "没 fileKey 的条目" },
      { id: "x", name: "空 fileKey", fileKey: "  " },
    ] },
    { name: "只有空分组", children: [{ name: "空", children: [] }] },
    { id: "c", name: "散装库", fileKey: "FC" },
  ]
  expect(PM.isLib({ fileKey: "F" })).toBe(true)
  expect(PM.isLib({ fileKey: "" })).toBe(false)
  expect(PM.isLib({ name: "分组", children: [] })).toBe(false)
  expect(PM.libTree(tree)).toEqual([
    { name: "终端", children: [
      { name: "手机", children: [{ id: "a", name: "A 库", fileKey: "FA" }] },
      { id: "b", name: "B 库", fileKey: "FB" },
    ] },
    { id: "c", name: "散装库", fileKey: "FC" },
  ])
  expect(PM.domains(tree).map((d: any) => [d.name, d.count])).toEqual([["终端", 2], ["其他", 1]])
  expect(PM.leaves(tree).map((l: any) => [l.id, l.path.join("/")])).toEqual([["a", "终端/手机"], ["b", "终端"], ["c", ""]])
  // 规整过的树再规整不变（同一批对象）：site.js 先规整再交给 domains，靠对象相等认出选中的库
  const once = PM.libTree(tree)
  const twice = PM.libTree(once)
  expect(twice.every((n: any, i: number) => n === once[i])).toBe(true)
  const libs = (ns: any[]): any[] => ns.flatMap((n) => (Array.isArray(n.children) ? libs(n.children) : [n]))
  const domLibs = libs(PM.domains(once).flatMap((d: any) => d.children))
  expect(domLibs.every((l: any) => libs(once).includes(l))).toBe(true)
  expect(PM.flatLibs(tree).map((n: any) => (n.group ? `[${n.name}]` : n.id))).toEqual(["[终端]", "[手机]", "a", "b", "c"])
})
