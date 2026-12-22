import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { CONTENT_END, CONTENT_START, loadSource, schemaIssues, type Pattern, type Source } from "../src/core/index.ts"
import { build, buildHash, fillTokens, releaseManifest, sourceHash, writeTree } from "../src/build/index.ts"
import { findChromium } from "../src/core/renderCheck.ts"
// 排版检查要开浏览器，只在专门的排版测试里打开（那里显式传 DS_CHECK_LAYOUT=1）
process.env.DS_CHECK_LAYOUT ??= "0"

const SRC = path.join(import.meta.dir, "fixtures/gts/source")
const tmp = () => mkdtempSync(path.join(os.tmpdir(), "dskit-"))
const src = loadSource(SRC)
const b = build(src, { version: "2.3.0" })
const f = (p: string) => b.files.get(p)!

/** run the generated check.mjs on pages; returns exit code + output */
function check(out: string, pages: string[]) {
  const r = spawnSync("node", [path.join(out, "agent/scripts/check.mjs"), ...pages], { encoding: "utf8" })
  return { code: r.status, out: r.stdout + r.stderr }
}

const demoPattern: Pattern = {
  $schema: "octo-pattern/1", uid: "pt_demo", id: "list-page", name: "列表页", category: "页面", status: "stable", contentArea: "main",
  layout: { region: "page", class: "page", children: [{ region: "main", tag: "main", class: "main", children: [
    { text: "告警列表", tag: "h1", class: "title" },
    { repeat: 2, node: { component: "button", props: { variant: "primary" } }, vary: [{}, { props: { variant: "secondary" } }] },
  ] }] },
  styles: { rules: [{ selector: ".page", declarations: [{ prop: "padding", value: "var(--space-size-16)" }] }, { selector: ".main", declarations: [{ prop: "display", value: "flex" }] }, { selector: ".title", declarations: [{ prop: "font-size", value: "var(--font-size-medium)" }] }] },
  docs: { summary: "资源列表：工具栏 + 表格 + 分页", useWhen: ["告警列表"], structure: ["页头", "列表区块"], rules: ["主要按钮最多一个", "空态按 README「内容状态」处理"] },
}
const withPattern = (): Source => ({ ...src, patterns: [{ file: "patterns/页面/list-page/pattern.json", data: demoPattern }], patternIndex: { $schema: "octo-index/1", categories: [{ id: "页面", label: "页面", order: 1, items: ["list-page"] }] } })

describe("产物结构（技术方案第 11 节）", () => {
  test("site/ 和 agent/ 的文件齐全", () => {
    for (const p of [
      "site/token.json", "site/token.css", "site/design.md", "site/preview.css", "site/components/index.json", "site/patterns/index.json",
      "site/components/通用类/button/spec.json", "site/components/通用类/button/preview.json", "site/components/通用类/button/按钮-Button.html",
      "agent/OCTO_DESIGN_SYSTEM.json", "agent/SKILL.md", "agent/tokens/tokens.css", "docs/README.md",
      "agent/components/gts.css", "agent/components/Button/README.md", "agent/components/Button/snippets.html",
      "agent/mappings.json", "agent/scripts/check.mjs",
    ]) expect(b.files.has(p)).toBe(true)
    // 12-21：给人看的说明不进 Skill 包（模型只读 SKILL.md，组件用 snippet 取）
    for (const p of ["agent/README.md", "agent/principles.md", "agent/tokens/tokens.md", "agent/layout/README.md", "agent/components/index.md"]) expect(b.files.has(p)).toBe(false)
    expect(b.stats).toMatchObject({ components: 2, combos: 40, patterns: 0, pixsoLinked: 2 })
  })
  test("没有时间戳：两次构建逐字节一致", () => {
    expect(buildHash(build(loadSource(SRC), { version: "2.3.0" }).files)).toBe(buildHash(b.files))
  })
  test("写盘可复现且增量：第二次写 0 个文件", () => {
    const out = tmp()
    expect(writeTree(out, b.files, { prune: true }).written.length).toBe(b.files.size)
    const again = writeTree(out, build(loadSource(SRC), { version: "2.3.0" }).files, { prune: true })
    expect(again).toEqual({ written: [], unchanged: b.files.size, removed: [] })
  })
  test("改一个 Token 只重写受影响的文件", () => {
    const out = tmp()
    writeTree(out, b.files, { prune: true })
    const s2 = loadSource(SRC)
    s2.tokens!.tokens["radius-size-normal"].$value = "6px"
    const w = writeTree(out, build(s2, { version: "2.3.0" }).files, { prune: true })
    expect(w.written.sort()).toEqual(["agent/SKILL.md", "agent/tokens/tokens.css", "site/components/导航类/tabs/页签-Tabs.html", "site/components/通用类/button/按钮-Button.html", "site/token.css", "site/token.json"].sort())
  })
  test("--only：只出指定组件的单项文件，共享文件照出", () => {
    const o = build(src, { version: "2.3.0", only: ["button"] })
    expect([...o.files.keys()].some((p) => p.includes("tabs/") || p.includes("Tabs/"))).toBe(false)
    expect(o.files.has("agent/components/Button/README.md")).toBe(true)
    expect(o.files.get("agent/components/gts.css")).toBe(f("agent/components/gts.css"))
  })
  test("prune 删掉不再产出的文件", () => {
    const out = tmp()
    writeTree(out, b.files, { prune: true })
    writeFileSync(path.join(out, "agent/stale.md"), "x")
    expect(writeTree(out, b.files, { prune: true }).removed).toEqual(["agent/stale.md"])
  })
})

describe("site/", () => {
  test("token.json：分栏、解析值、引用、色板", () => {
    const t = JSON.parse(f("site/token.json"))
    expect(t.format).toBe("octo-tokens/1")
    const pal = t.color.groups.find((g: { id: string }) => g.id === "color-brand")
    expect(pal.kind).toBe("palette")
    expect(pal.tokens.find((x: { name: string }) => x.name === "brand-50").value).toBe("#0067D1")
  })
  test("token.json：字号与行高配成一条文字样式", () => {
    const styles = JSON.parse(f("site/token.json")).typography.groups.find((g: { kind?: string }) => g.kind === "styles")
    expect(styles.tokens.find((x: { name: string }) => x.name === "font-size-small")).toMatchObject({ fontSize: "12px", lineHeight: "20px", refs: { lineHeight: "font-line-height-small" } })
    expect(styles.tokens.some((x: { name: string }) => x.name.startsWith("font-line-height"))).toBe(false)
  })
  test("spec.json / preview.json 与 v6 详情页字段一致", () => {
    const s = JSON.parse(f("site/components/通用类/button/spec.json"))
    expect(s).toMatchObject({ name: "Button", title: "按钮", group: "通用类", preview: { file: "按钮-Button.html", matrix: "preview.json" } })
    expect(s.pixso.nodeId).toBe("2:820")
    const m = JSON.parse(f("site/components/通用类/button/preview.json"))
    expect(Object.keys(m.combos).length).toBe(25)
    expect(m.default).toEqual({ variant: "primary", state: "default" })
  })
  test("design.md 里的 Token 引用换成当前值", () => {
    expect(f("site/design.md")).not.toContain("{color-brand}")
    expect(fillTokens("主色 {color-brand}，{not-a-token}", src.tokens!.tokens)).toBe("主色 #0067D1，{not-a-token}")
  })
  test("详情页预览不带关联属性、不加前缀", () => {
    expect(f("site/preview.css")).toContain(".btn{")
    expect(f("site/preview.css")).not.toContain(".gts-")
  })
})

describe("agent/", () => {
  test("组件样式加前缀，状态类有真实伪类孪生，根类带 body 排版", () => {
    const css = f("agent/components/gts.css")
    expect(css).toContain(".gts-btn.gts-primary:where(:not(.gts-disabled):not(.gts-dis):not([disabled])):hover{")
    expect(css).toContain("body,.gts-root{")
    expect(css).not.toContain("gts-gts")
  })
  test("片段：关联属性只在根元素上，类名加前缀", () => {
    const sn = f("agent/components/Button/snippets.html")
    expect(sn).toContain('<section id="variant-primary--state-hover" data-combo="variant=primary&amp;state=hover">')
    expect(sn.match(/data-ds-component="button"/g)!.length).toBe(25)
    expect(sn).toContain('class="gts-btn gts-primary')
  })
  test("mappings 以组件 id 为键，带根类", () => {
    const m = JSON.parse(f("agent/mappings.json"))
    expect(m.button).toMatchObject({ fileKey: "ktaB_h0CgSfZUkSOoPua7Q", nodeId: "2:820", rootClass: "gts-btn", folder: "Button" })
    expect(m.tabs.rootClass).toBe("gts-seg")
  })
  test("SKILL.md、登记文件：变量全部填好，含 Pixso 规则", () => {
    const skill = f("agent/SKILL.md")
    expect(skill).not.toMatch(/\{\{/)
    expect(skill).toContain("version: 2.3.0")
    expect(skill).toContain("data-pixso-*")
    expect(skill).toContain("#0067D1")
  })
  test("SKILL.md：设计系统没定义的悬停反馈在页面里按固定做法补，并在回复里说明；不让模型读样式文件", () => {
    const skill = f("agent/SKILL.md")
    expect(skill).toContain("**设计系统没定义的悬停反馈**")
    expect(skill).toContain("color-mix(in srgb, currentColor 8%, transparent)")
    expect(skill).toContain("/* 页面补充：设计系统未定义 */")
    expect(skill).not.toContain("grep -c")
  })
  test("SKILL.md：12-21 新结构——规范在正文里、组件用命令取、不跑自检、不截图、重复数据 5–8 条", () => {
    const skill = f("agent/SKILL.md")
    for (const h of ["## 生成步骤", "## 设计手册", "## Token", "## 排版积木", "## 组件索引"]) expect(skill).toContain(h)
    expect(skill).toContain("**不要打开本包里的任何文件**")
    expect(skill).toContain('node "<本包>/scripts/ds.mjs" snippet')
    expect(skill).not.toContain("check.mjs")
    expect(skill).not.toContain("## 文件地图")
    expect(skill).toContain("不要用浏览器截图检查")
    expect(skill).toContain("表格、列表写 5–8 条")
    expect(skill).toContain("`color-text-primary`")
    expect(skill).toMatch(/\| Button \| 按钮 \|/)
  })
  test("SKILL.md：没有骨架的设计系统，init 用 none", () => {
    const skill = f("agent/SKILL.md")
    expect(skill).toContain('init "<产物目录>" none <kebab-case 页面名>')
    expect(skill).not.toContain("选骨架")
    expect(skill).not.toContain("## 页面骨架")
  })
  test("登记文件：变量全部填好", () => {
    const reg = JSON.parse(f("agent/OCTO_DESIGN_SYSTEM.json"))
    expect(reg).toMatchObject({ id: "gts", version: "2.3.0", knowledge: { componentsCss: "components/gts.css" }, octo: { skillName: "design-system-gts" } })
    expect(reg.knowledge.patterns).toBeUndefined()
  })
})

describe("Agent 包自检（scripts/check.mjs）", () => {
  const out = tmp()
  writeTree(out, b.files)
  test("全部片段 0 错误", () => {
    const r = check(out, ["Button", "Tabs"].map((n) => path.join(out, `agent/components/${n}/snippets.html`)))
    expect(r.out).not.toContain("✗")
    expect(r.code).toBe(0)
  })
  test("能拦住：写死颜色、不存在的类、不存在的 Token、丢失 / 改动 Pixso 关联", () => {
    const page = path.join(out, "bad.html")
    writeFileSync(page, `<!doctype html><html><head><link rel="stylesheet" href="tokens.css"><link rel="stylesheet" href="gts.css">
<style>.page-x{color:#ff0000;margin:var(--no-such-token)}</style></head><body class="gts-root">
<button class="gts-btn gts-primary">没有关联属性</button>
<button class="gts-btn" data-ds-component="button" data-pixso-file-key="ktaB_h0CgSfZUkSOoPua7Q" data-pixso-node-id="9:999">改了节点</button>
<span class="gts-made-up">x</span></body></html>`)
    const r = check(out, [page])
    expect(r.code).toBe(1)
    for (const s of ["写死颜色 #ff0000", "不存在的 Token --no-such-token", "不存在的类名 gts-made-up", "Button 的 Pixso 关联属性被改动了", "丢了 Pixso 关联"]) expect(r.out).toContain(s)
  })
})

describe("排版积木、通用设计原则、排版检查（第二轮）", () => {
  test("Agent 包带 layout/layout.css，积木表和原则在 SKILL.md；积木全是 :where()，不带颜色", () => {
    const css = f("agent/layout/layout.css")
    expect(css.split("\n")[0]).toMatch(/^\/\* .+ 2\.3\.0 · 排版积木 \*\/$/)
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").split("}").map((r) => r.split("{")[0].trim()).filter((r) => r && !r.startsWith("@") && !/^(syntax|inherits|initial-value)/.test(r))
    for (const sel of rules) expect(sel.startsWith(":where(")).toBe(true)
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|font-size|border-radius|box-shadow|background/)
    // 积木表和通用原则在 SKILL.md 里；layout/README.md、principles.md 不再进 Skill 包
    expect(f("agent/SKILL.md")).toContain("## 排版积木")
    expect(f("agent/SKILL.md")).toContain("### 通用原则")
    expect(f("agent/SKILL.md")).not.toContain("__SPACING__")
    expect(JSON.parse(f("agent/OCTO_DESIGN_SYSTEM.json")).knowledge).toMatchObject({ layoutCss: "layout/layout.css", cli: "scripts/ds.mjs" })
  })
  test("SKILL.md：读积木和原则、复制并引入 layout.css、排列用积木、不给容器写 height:100%", () => {
    const skill = f("agent/SKILL.md")
    expect(skill).toContain("### 通用原则")
    expect(skill).toContain("| `lay-stack` | 竖排 |")
    expect(f("agent/scripts/ds.mjs")).toContain('"layout/layout.css"')
    expect(skill).toContain("不要给卡片、面板这类容器写固定高度或 `height:100%` 来对齐")
  })
  test("骨架 template.html 引入 layout.css", () => {
    const bp = build(withPattern(), { version: "2.3.0" })
    expect(bp.files.get("agent/patterns/list-page/template.html")!).toContain('<link rel="stylesheet" href="../../layout/layout.css">')
  })
  const out = tmp()
  writeTree(out, b.files)
  const run = (html: string, env: Record<string, string> = {}) => {
    const page = path.join(out, `p-${Math.random().toString(36).slice(2)}.html`)
    writeFileSync(page, html)
    const r = spawnSync("node", [path.join(out, "agent/scripts/check.mjs"), page], { encoding: "utf8", env: { ...process.env, ...env } })
    return { code: r.status, out: r.stdout + r.stderr }
  }
  const head = `<!doctype html><html><head><link rel="stylesheet" href="agent/tokens/tokens.css"><link rel="stylesheet" href="agent/layout/layout.css"><link rel="stylesheet" href="agent/components/gts.css">`
  test("能拦住：不存在的积木类名、用了积木没引入 layout.css", () => {
    const off = { DS_CHECK_LAYOUT: "0" }
    expect(run(`${head}</head><body class="gts-root"><div class="lay-grid lay-cols-3"></div></body></html>`, off).out).not.toContain("✗")
    expect(run(`${head}</head><body class="gts-root"><div class="lay-grid lay-cols-9"></div></body></html>`, off).out).toContain("不存在的排版积木 lay-cols-9")
    expect(run(`${head.replace(/<link[^>]*layout\.css">/, "")}</head><body class="gts-root"><div class="lay-stack"></div></body></html>`, off).out).toContain("没有引入 layout.css")
  })
  const browser = process.env.DS_KIT_CHROMIUM || findChromium() || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find((p) => existsSync(p))
  test.skipIf(!browser)("排版检查：卡片写 height:100% 加内边距撑出所在行（2026-12-07 监控总览的问题）会报错；改用积木后 0 错误", () => {
    const env = { DS_KIT_CHROMIUM: browser!, DS_CHECK_LAYOUT: "1" }
    const cards = (cls: string, card: string) => `<section class="${cls}">${[1, 2, 3].map((i) => `<div class="${card}"><p>卡片 ${i}</p>${"<p>内容</p>".repeat(i)}<a class="lay-push">查看更多</a></div>`).join("")}</section><div class="page-next">下面的区块</div>`
    const bad = run(`${head}<style>.page-cards{display:grid;grid-template-columns:repeat(3,1fr)}.page-card{box-sizing:content-box;height:100%;padding:var(--space-size-24);display:flex;flex-direction:column}</style></head><body class="gts-root">${cards("page-cards", "page-card")}</body></html>`, env)
    expect(bad.code).toBe(1)
    expect(bad.out).toContain("排版：")
    expect(bad.out).toContain("超出父元素")
    expect(bad.out).toContain("height:100%")
    const good = run(`${head}<style>.page-card{box-sizing:content-box;padding:var(--space-size-24)}</style></head><body class="gts-root">${cards("lay-grid lay-cols-3", "page-card lay-card")}</body></html>`, env)
    expect(good.out).not.toContain("✗")
  })
  test.skipIf(!browser)("排版检查：页面内容比窗口宽、文字被裁掉会报错", () => {
    const r = run(`${head}<style>.page-wide{width:4000px}.page-clip{width:40px;overflow:hidden;white-space:nowrap}</style></head><body class="gts-root"><div class="page-wide">宽</div><div class="page-clip">很长很长很长的一段文字</div></body></html>`, { DS_KIT_CHROMIUM: browser!, DS_CHECK_LAYOUT: "1" })
    expect(r.out).toContain("页面内容比窗口宽")
    expect(r.out).toContain("文字在右侧被裁掉")
  })
  test("没有浏览器时报「排版检查跳过」，不当成通过", () => {
    const r = run(`${head}</head><body class="gts-root"></body></html>`, { DS_CHECK_LAYOUT: "1", DS_KIT_CHROMIUM: "/no/such/browser", PLAYWRIGHT_BROWSERS_PATH: "/no/such/dir", HOME: out, PATH: path.dirname(process.execPath) })
    if (process.platform !== "darwin" || !existsSync("/Applications/Google Chrome.app")) expect(r.out).toContain("排版检查跳过")
  })
})

describe("Pattern", () => {
  const bp = build(withPattern(), { version: "2.3.0" })
  test("骨架：内容区注释、关联属性只在组件根上、Agent 自检 0 错误", () => {
    const t = bp.files.get("agent/patterns/list-page/template.html")!
    expect(t.indexOf(CONTENT_START)).toBeGreaterThan(t.indexOf('<main class="gts-main">'))
    expect(t).toContain(CONTENT_END)
    expect(t.match(/data-ds-component="button"/g)!.length).toBe(2)
    expect(t).toContain('<body class="gts-root"')
    const out = tmp()
    writeTree(out, bp.files)
    const r = check(out, [path.join(out, "agent/patterns/list-page/template.html")])
    expect(r.out).not.toContain("✗")
  })
  test("索引、README、详情页文件、样式", () => {
    // 骨架说明给人和 MCP 读取工具用，放 docs/；Skill 包里只有 template.html
    expect(bp.files.get("docs/patterns/list-page/README.md")).toContain("主要按钮最多一个")
    expect(bp.files.has("agent/patterns/list-page/README.md")).toBe(false)
    expect(bp.files.has("agent/patterns/index.md")).toBe(false)
    expect(JSON.parse(bp.files.get("site/patterns/index.json")!).items).toEqual(["页面/list-page/spec.json"])
    expect(bp.files.has("site/patterns/页面/list-page/列表页.html")).toBe(true)
    expect(bp.files.get("agent/components/gts.css")).toContain(".gts-page{padding:var(--space-size-16)}")
    expect(JSON.parse(bp.files.get("agent/OCTO_DESIGN_SYSTEM.json")!).knowledge.patterns).toBe("patterns")
    expect(bp.files.get("agent/SKILL.md")).toContain('选骨架（`list-page`，没有合适的写 `none`）')
    expect(bp.files.get("agent/SKILL.md")).toContain("### 列表页（`list-page`）")
  })
  test("SKILL.md：有骨架时 init 建页面、分块 edit 写内容区，不用 write 整页重写", () => {
    const skill = bp.files.get("agent/SKILL.md")!
    expect(skill).toContain("第 1 次：把内容区开始 / 结束注释之间的占位内容整段换成页面主体")
    expect(skill).toContain("不要用 write 整页重写")
    expect(skill).toContain("**不要在思考里打草稿")
    expect(skill).not.toMatch(/\{\{/)
  })
})

describe("release.json 与来源哈希", () => {
  test("来源哈希稳定，改一个字节就变", () => {
    const dir = tmp()
    cpSync(SRC, dir, { recursive: true })
    const h = sourceHash(dir)
    expect(h).toBe(sourceHash(SRC))
    const p = path.join(dir, "tokens.json")
    writeFileSync(p, readFileSync(p, "utf8") + " ")
    expect(sourceHash(dir)).not.toBe(h)
  })
  test("release.json 通过 octo-ds-release/1 校验", () => {
    const r = releaseManifest({ systemId: "gts", releaseId: "r6", version: "2.3.0", note: "W3 构建", publishedAt: "2026-11-26T12:00:00+0800", sourceHash: sourceHash(SRC), stats: b.stats, checks: { ok: true, agentCheck: "0 错误" } })
    expect(schemaIssues("release", r, "release.json")).toEqual([])
  })
})

describe("识别类进入 Agent 包", () => {
  const s2 = loadSource(SRC)
  s2.components.find((c) => c.data.id === "button")!.data.design!.pixso!.identityClass = "btn"
  const bi = build(s2, { version: "2.3.0" })
  const out = tmp()
  writeTree(out, bi.files)
  test("mappings、SKILL.md、README 写明识别类", () => {
    expect(JSON.parse(bi.files.get("agent/mappings.json")!).button.identityClass).toBe("gts-btn")
    expect(bi.files.get("agent/SKILL.md")).toContain("`gts-btn`（Button）")
    expect(bi.files.get("agent/components/Button/README.md")).toContain("凡是带 `gts-btn` 类的元素都是按钮")
  })
  test("自检拦住自己写的、没带关联属性的按钮", () => {
    const page = path.join(out, "hand.html")
    writeFileSync(page, `<!doctype html><html><head><link rel="stylesheet" href="tokens.css"><link rel="stylesheet" href="gts.css"></head><body class="gts-root">
<button class="gts-btn gts-primary">自己写的按钮</button></body></html>`)
    const r = check(out, [page])
    expect(r.code).toBe(1)
    expect(r.out).toContain("带 gts-btn 的元素（即 Button）没有 Pixso 关联属性")
  })
  test("片段本身仍然 0 错误", () => {
    expect(check(out, [path.join(out, "agent/components/Button/snippets.html")]).code).toBe(0)
  })
})


describe("12-21 命令行 ds.mjs 和页面样式", () => {
  const run = (out: string, ...args: string[]) => spawnSync("node", [path.join(out, "agent/scripts/ds.mjs"), ...args], { encoding: "utf8" })
  test("init：放样式和交互脚本、按骨架建页面、输出内容区；页面已存在时只更新样式；版本变了重新放", () => {
    const out = tmp(), dir = tmp()
    writeTree(out, build(withPattern(), { version: "2.3.0" }).files)
    const r = run(out, "init", dir, "list-page", "alarm")
    expect(r.status).toBe(0)
    expect(r.stdout).toContain(CONTENT_START)
    const page = readFileSync(path.join(dir, "alarm.html"), "utf8")
    expect(page).toContain('<link rel="stylesheet" href="gts-assets/tokens.css">')
    expect(page).toContain('<link rel="stylesheet" href="gts-assets/layout.css">')
    expect(page).not.toContain("../../")
    for (const x of ["tokens.css", "layout.css", "gts.css", "gts-interact.js"]) expect(existsSync(path.join(dir, "gts-assets", x))).toBe(true)
    writeFileSync(path.join(dir, "alarm.html"), "改过的页面")
    expect(run(out, "init", dir, "list-page", "alarm").stdout).toContain("页面已存在")
    expect(readFileSync(path.join(dir, "alarm.html"), "utf8")).toBe("改过的页面")
    writeTree(out, build(withPattern(), { version: "2.4.0" }).files)
    expect(run(out, "init", dir, "none", "alarm").stdout).toContain("已更新到 2.4.0")
    expect(readFileSync(path.join(dir, "gts-assets/tokens.css"), "utf8").split("\n")[0]).toContain("2.4.0")
    expect(run(out, "init", dir, "no-such", "x").status).toBe(1)
  })
  test("init：从上一版产物升级，版本号没变但交互脚本变了也换成本包的（12-21 P0）", () => {
    const out = tmp(), dir = tmp()
    writeTree(out, build(withPattern(), { version: "2.3.0" }).files)
    expect(run(out, "init", dir, "list-page", "alarm").status).toBe(0)
    expect(run(out, "init", dir, "list-page", "alarm").stdout).toContain("已是最新版本")
    // 模拟上一版留下的旧脚本：tokens.css 第一行（设计系统 + 版本）没变，只有脚本不同
    const old = path.join(dir, "gts-assets/gts-interact.js")
    writeFileSync(old, "/* 上一版的交互脚本 */")
    const r = run(out, "init", dir, "list-page", "alarm")
    expect(r.stdout).toContain("已更新到 2.3.0：gts-interact.js")
    expect(readFileSync(old, "utf8")).toBe(readFileSync(path.join(out, "agent/components/gts-interact.js"), "utf8"))
    expect(readFileSync(path.join(dir, "alarm.html"), "utf8")).toContain(CONTENT_START)
  })
  test("清单和 SKILL.md 引用的本地文件都在包里；不再引用已删除的 README（12-21 P0）", () => {
    const files = build(withPattern(), { version: "1.0.0" }).files
    const has = (rel: string) => {
      const re = new RegExp("^agent/" + rel.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]+") + "(/|$)")
      return [...files.keys()].some((k) => re.test(k))
    }
    const reg = JSON.parse(files.get("agent/OCTO_DESIGN_SYSTEM.json")!)
    const refs: string[] = [...Object.values(reg.knowledge as Record<string, string>)]
    for (const lv of Object.values(reg.loading as Record<string, { load?: string[]; onDemand?: string[]; after?: string[] }>))
      for (const x of [...(lv.load ?? []), ...(lv.onDemand ?? []), ...(lv.after ?? [])]) refs.push(x)
    const paths = refs.map((x) => x.split(/[\s（]/)[0]).filter((x) => /^[\w*.-]+(\/[\w*.-]+)*\.?\w*$/.test(x) && /[./]/.test(x))
    expect(paths.length).toBeGreaterThan(5)
    for (const p of paths) expect([p, has(p)]).toEqual([p, true])
    const skill = files.get("agent/SKILL.md")!
    expect(skill).not.toContain("README「")
    expect(skill).toContain("空态按本页「内容状态」处理")
    for (const m of skill.matchAll(/`((?:tokens|components|layout|patterns|scripts)\/[\w./-]+)`/g)) expect([m[1], has(m[1])]).toEqual([m[1], true])
  })
  test("snippet：一次取多个，关键词跟在组件后面；定格展示态不给；中文名也认", () => {
    const out = tmp()
    writeTree(out, b.files)
    const r = run(out, "snippet", "Button", "次要", "Tabs")
    expect(r.status).toBe(0)
    expect(r.stdout).toContain("===== Button 按钮 =====")
    expect(r.stdout).toContain("===== Tabs")
    expect(r.stdout).toContain("<!-- 次要")
    expect(r.stdout).not.toMatch(/class="[^"]*gts-(hover|focus|active)(?![\w-])/)
    expect(run(out, "snippet", "按钮").stdout).toContain("默认片段：")
    expect(run(out, "snippet", "Nope").status).toBe(1)
  })
  test("snippet：带空格的参数按词拆开；不认识的组件只提示、不影响其他；一个组件跟多个关键词各取一种", () => {
    const out = tmp()
    writeTree(out, b.files)
    const r = run(out, "snippet", "Nope", "Button 次要", "Tabs")
    expect(r.status).toBe(0)
    expect(r.stdout).toContain("没有组件「Nope」")
    expect(r.stdout).toContain("<!-- 次要")
    expect(r.stdout).toContain("===== Tabs")
    const titles = [...f("agent/components/Button/snippets.html").matchAll(/<h3>([^<·]+)/g)].map((m) => m[1].trim())
    const kinds = [...new Set(titles)].slice(0, 2)
    const m = run(out, "snippet", "Button", ...kinds, "没有这种")
    for (const k of kinds) expect(m.stdout).toContain(`<!-- ${k}`)
    expect(m.stdout).toContain("没有「没有这种」这种类型")
  })
  test("SKILL 说明页面脚本读哪些状态类、样式副本不要读", () => {
    const skill = f("agent/SKILL.md")
    expect(skill).toMatch(/读元素上的状态类（[^）]*gts-/)
    expect(skill).toContain("同样不要打开、grep")
  })
  test("Agent 样式去掉 html / body 上的「禁止整页滚动」（预览框用的），预览样式照旧", () => {
    const s2 = loadSource(SRC)
    s2.styles!.rules.unshift({ selector: "html, body", declarations: [{ prop: "margin", value: "0" }, { prop: "overflow", value: "hidden" }] })
    const o = build(s2, { version: "2.3.0" }).files
    expect(o.get("agent/components/gts.css")).toContain("html, body{margin:0}")
    expect(o.get("agent/components/gts.css")).not.toMatch(/html, body\{[^}]*overflow/)
    expect(o.get("site/preview.css")).toContain("overflow:hidden")
  })
})
