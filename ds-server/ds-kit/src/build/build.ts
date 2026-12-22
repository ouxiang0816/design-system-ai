// Builder (W3): one source snapshot -> site/ (detail page data) + agent/ (Agent package), everything through the renderer.
// Pure: returns a sorted path -> content map. Same source + same kit version => byte-identical output (no timestamps here).
import { readFileSync } from "node:fs"
import path from "node:path"
import type { Component, Pattern, Source, StyleRule, Token, Tokens, TokenValue } from "../core/types.ts"
import { KIT_VERSION } from "../core/version.ts"
import { escapeHtml, render as renderTpl } from "../core/tpl.ts"
import { identitiesOf, renderCombos, renderCombo, rulesCss, keyframesCss, interactionClasses, baseTwins, type Identity } from "../core/render.ts"
import { renderPattern, CONTENT_START, CONTENT_END } from "../core/pattern.ts"
import { expand } from "../core/combos.ts"
import { componentPreviewHtml, patternPreviewHtml } from "../core/preview.ts"
import { refOf, resolve, tokensCss, textStylesOf, type TextStyle } from "../core/tokens.ts"
import { classesOf, varsIn } from "../core/css.ts"
import { aliasRules, classAliases, tokenAliases, tokenAliasesCss } from "../core/aliases.ts"

export type BuildOptions = {
  /** semver written into SKILL.md / OCTO_DESIGN_SYSTEM.json */
  version: string
  /** incremental preview: only (re)generate per-item files of these component / pattern ids; shared files are always built */
  only?: string[]
}
export type BuildStats = { components: number; patterns: number; combos: number; tokens: number; files: number; pixsoLinked: number }
export type BuildResult = { files: Map<string, string>; stats: BuildStats }

import { TEMPLATES_DIR as TEMPLATES } from "../core/paths.ts"
import { intentRules, intentsMarkdown } from "./intents.ts"
import { computeInteractions, inputResetCss, interactionsSummary, optionFeedbackCss, optionKinds, selectorClasses, type Interactions } from "./interactions.ts"

/** Octo Skill 名 = 本机目录名：统一加前缀 design-system-，如 design-system-ict（12-09 内网约定，原来是 <id>-design-system） */
export const skillNameOf = (id: string) => `design-system-${id}`
const json = (v: unknown) => JSON.stringify(v, null, 1) + "\n"
const FROZEN = ["hover", "hov", "focus", "active"]

/** Components / patterns in index order (category order, then item order); anything not indexed goes last, sorted by id. */
function ordered<T extends { id: string; category: string }>(items: { data: T }[], index?: Source["componentIndex"]) {
  const byId = new Map(items.map((x) => [x.data.id, x.data]))
  const out: { cat: { id: string; label: string }; item: T }[] = []
  const cats = [...(index?.categories ?? [])].sort((a, b) => a.order - b.order)
  for (const c of cats) for (const id of c.items) if (byId.has(id)) out.push({ cat: c, item: byId.get(id)! }), byId.delete(id)
  for (const t of [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))) out.push({ cat: { id: t.category, label: t.category }, item: t })
  return out
}

const tokenText = (v: TokenValue | undefined) => (v === undefined ? "" : typeof v === "string" ? v : Object.values(v).join(" / "))

/** Replace {token-name} in guide text with the token's current value. */
export const fillTokens = (text: string, tokens: Record<string, Token>) =>
  text.replace(/\{([a-z][a-z0-9-]*)\}/g, (m, n: string) => (tokens[n] ? tokenText(resolve(tokens, n)) : m))

const usedTokens = (rules: { declarations: { value: string }[] }[], tokens: Record<string, Token>) =>
  [...new Set(rules.flatMap((r) => r.declarations.flatMap((d) => varsIn(d.value))))].filter((n) => tokens[n]).sort()

// ------------------------------------------------------------------ site/

const SECTION: Record<string, string> = { color: "color", spacing: "spacing", size: "spacing", radius: "radius", shadow: "shadow", typography: "typography", border: "other", other: "other" }
const SECTION_TITLE: Record<string, string> = { color: "颜色", spacing: "间距", radius: "圆角", typography: "字体", shadow: "阴影" }

/** token.json: the detail page's view (v6 shape): sections -> groups -> tokens with resolved value and ref. */
function tokenView(src: Source) {
  const doc = src.tokens!
  const sys = src.system!
  const out: Record<string, unknown> = { format: "octo-tokens/1", name: sys.name, themes: sys.themes, remBase: 16 }
  const entry = (n: string, t: Token) => ({
    name: n, token: n, value: tokenText(resolve(doc.tokens, n)), ref: refOf(t.$value) ?? null, desc: t.description ?? "",
    src: (t.meta?.src as string[] | undefined) ?? [],
    ...Object.fromEntries(Object.entries(t.modes ?? {}).map(([m, v]) => [m, tokenText(typeof v === "string" && refOf(v) ? resolve(doc.tokens, refOf(v)!) : v)])),
  })
  const families: unknown[] = []
  for (const g of [...doc.groups].sort((a, b) => a.order - b.order)) {
    const sec = SECTION[g.category] ?? "other"
    const list = Object.entries(doc.tokens).filter(([, t]) => t.group === g.id)
    const fam = list.filter(([, t]) => t.$type === "fontFamily")
    for (const [n, t] of fam) {
      const stack = tokenText(resolve(doc.tokens, n))
      families.push({ name: n, token: n, stack, names: stack.split(",").map((s) => s.trim().replace(/^"|"$/g, "")), desc: t.description ?? "", ref: refOf(t.$value) ?? null, src: (t.meta?.src as string[]) ?? [] })
    }
    const rest = list.filter(([, t]) => t.$type !== "fontFamily")
    if (!rest.length) continue
    const kind =
      sec === "color" && rest.every(([, t]) => t.tier === "primitive") ? "palette"
        : sec === "typography" ? (rest.every(([, t]) => t.$type === "fontWeight") ? "weights" : "styles")
        : undefined
    const s = (out[sec] ??= { ...(SECTION_TITLE[sec] ? { title: SECTION_TITLE[sec] } : {}), groups: [] as unknown[] }) as { groups: unknown[] }
    const tokens = kind === "styles" ? textStyles(rest, doc, g.id) : rest.map(([n, t]) => entry(n, t))
    s.groups.push({ id: g.id, label: g.label, ...(kind ? { kind } : {}), ...(g.heading ? { heading: g.heading } : {}), tokens })
  }
  if (families.length) ((out.typography ??= { title: SECTION_TITLE.typography, groups: [] }) as Record<string, unknown>).families = families
  return out
}

/** Text styles for the detail page: font-size-x paired with font-line-height-x (or a typography token), one entry each. */
function textStyles(list: [string, Token][], doc: Tokens, group: string): Record<string, unknown>[] {
  const all = doc.tokens
  const val = (n?: string) => (n && all[n] ? tokenText(resolve(all, n)) : null)
  const pairs = new Map<string, TextStyle>(textStylesOf(doc, group).map((s) => [s.name, s]))
  return list.flatMap(([n, t]): Record<string, unknown>[] => {
    const base = { name: n, token: n, category: "", desc: t.description ?? "", src: (t.meta?.src as string[]) ?? [] }
    if (t.$type === "typography" && typeof t.$value === "object") {
      const v = t.$value
      return [{ ...base, fontSize: v.fontSize, lineHeight: v.lineHeight, fontWeight: v.fontWeight ?? null, refs: {} }]
    }
    // 哪些是字号、行高 / 字重怎么配对：和校验共用 textStylesOf
    const s = pairs.get(n)
    if (!s) return []
    return [{ ...base, fontSize: val(n), lineHeight: val(s.lineHeight), fontWeight: val(s.fontWeight), refs: { fontSize: n, ...(s.lineHeight ? { lineHeight: s.lineHeight } : {}), ...(s.fontWeight ? { fontWeight: s.fontWeight } : {}) } }]
  })
}

function componentSpec(c: Component, cat: string, src: Source) {
  const p = c.design?.pixso
  return {
    name: c.enName, title: c.name, id: c.id, group: cat, status: c.status,
    summary: c.docs.summary, parts: c.docs.parts ?? [], use: c.docs.use, dont: c.docs.dont ?? [],
    variants: c.props.map((x) => ({ key: x.key, label: x.label, options: x.values, default: x.default })),
    states: { key: c.states.key, label: c.states.label, options: c.states.values.map(({ value, label }) => ({ value, label })), default: c.states.default },
    tokens: usedTokens(c.styles.rules, src.tokens!.tokens),
    pixso: p ? { url: p.url ?? null, fileKey: p.fileKey, nodeId: p.nodeId, componentKey: p.componentKey ?? null, designName: p.designName ?? null } : null,
    preview: { file: `${c.name}-${c.enName}.html`, matrix: "preview.json" },
  }
}

function componentMatrix(c: Component) {
  const file = `${c.name}-${c.enName}.html`
  const def = renderCombo(c, {}, { attrs: false })
  return {
    keys: [...c.props.map((p) => p.key), c.states.key],
    default: def.when,
    variants: c.props.map((p) => ({ key: p.key, label: p.label, options: p.values })),
    states: { mode: "single", key: c.states.key, label: c.states.label, options: c.states.values.map(({ value, label }) => ({ value, label })) },
    combos: Object.fromEntries(renderCombos(c, { attrs: false }).map((x) => [x.key, `${file}#${x.key}`])),
  }
}

// ------------------------------------------------------------------ agent/

const sectionId = (key: string) => key.replace(/&/g, "--").replace(/=/g, "-")

function snippetsHtml(c: Component, prefix: string, css: string, identities: Identity[], keep?: Set<string>, tokens: Record<string, Token> = {}) {
  const list = renderCombos(c, { prefix, identities, keep, unframe: true })
  // headings use the system's own type tokens when it has them (GTS names); otherwise they inherit
  const tv = (prop: string, name: string) => (tokens[name] ? `${prop}:var(--${name})` : "")
  const h3 = ["margin:0 0 8px", tv("font-size", "font-size-small"), tv("font-weight", "font-weight-normal")].filter(Boolean).join(";")
  const h1 = tv("font-size", "font-size-medium")
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(c.name)} ${escapeHtml(c.enName)} 片段</title>
<link rel="stylesheet" href="../../tokens/tokens.css"><link rel="stylesheet" href="../${css}">
<style>body{margin:0;padding:24px}section{margin:0 0 24px}h3{${h3}}</style>
</head><body class="${prefix}-root">
<h1${h1 ? ` style="${h1}"` : ""}>${escapeHtml(c.name)} ${escapeHtml(c.enName)}</h1>
${list.map((x) => `<section id="${sectionId(x.key)}" data-combo="${escapeHtml(x.key)}">
<h3>${escapeHtml(x.labels.join(" · "))}</h3>
<!-- 片段开始 -->
${x.html}
<!-- 片段结束 -->
</section>`).join("\n")}
</body></html>
`
}

function componentReadme(c: Component, cat: string, prefix: string, src: Source, identities: Identity[]) {
  const p = c.design?.pixso
  const keep = src.vendoredClasses
  const def = renderCombo(c, {}, { prefix, identities, keep, unframe: true })
  const first = c.props[0]
  // each other value of the first prop, in the default state when that combination exists, else its first combination
  // (a value may exist only in some states, e.g. Search "focused")
  const existing = expand(c)
  const variants = first
    ? first.values.filter((v) => v.value !== first.default).flatMap((v) => {
        const w = existing.find((e) => e.when[first.key] === v.value && e.when[c.states.key] === c.states.default) ?? existing.find((e) => e.when[first.key] === v.value)
        return w ? [renderCombo(c, w.when, { prefix, identities, keep, unframe: true })] : []
      })
    : []
  const toks = usedTokens(c.styles.rules, src.tokens!.tokens)
  const list = (title: string, items?: string[]) => (items?.length ? [`## ${title}`, "", ...items.map((x) => `- ${x}`), ""] : [])
  return [
    `# ${c.name} ${c.enName}`, "", c.docs.summary, "", `分组：${cat}。组件 id：\`${c.id}\`。`, "",
    ...(p ? [`> 已关联 Pixso 设计组件「${p.designName ?? c.enName}」。复制片段时**保留根元素的 \`data-ds-component\` 和 \`data-pixso-*\` 属性**，只改文字和数量；导入 Pixso 画板时靠它们还原成设计组件。${p.identityClass ? `页面里**凡是带 \`${prefix}-${p.identityClass}\` 类的元素都是${c.name}**，都要带这些属性（自检会查）。` : ""}`, ""] : []),
    ...list("怎么用", c.docs.use), ...list("不要", c.docs.dont), ...list("组成", c.docs.parts),
    ...c.props.flatMap((x) => [`## ${x.label}（\`${x.key}\`）`, "", x.values.map((v) => `\`${v.value}\` ${v.label}${v.value === x.default ? "（默认）" : ""}`).join(" · "), ""]),
    `## ${c.states.label}`, "", c.states.values.map((v) => `\`${v.value}\` ${v.label}`).join(" · "), "",
    ...(toks.length ? ["## 用到的 Token", "", toks.map((t) => `\`${t}\``).join(" "), ""] : []),
    "## 代码片段", "",
    `复制下面的 HTML 使用（需已引入 tokens.css 和 ${prefix}.css）。真实页面里交互态由 CSS 自动处理，不要手写 ${FROZEN.map((f) => `\`${prefix}-${f}\``).join("、")} 这些「定格展示」类。其他组合在同目录 \`snippets.html\` 里按 \`id\` 找。`, "",
    `默认（${def.labels.join(" · ")}）：`, "", "```html", def.html, "```", "",
    ...variants.flatMap((v) => [`${v.labels.join(" · ")}：`, "", "```html", v.html, "```", ""]),
  ].join("\n")
}


function patternTemplate(p: Pattern, prefix: string, css: string, components: Map<string, Component>, identities: Identity[], keep?: Set<string>, script?: string) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(p.name)}</title>
<link rel="stylesheet" href="../../tokens/tokens.css">
<link rel="stylesheet" href="../../layout/layout.css">
<link rel="stylesheet" href="../../components/${css}">${script ? `\n<script src="../../components/${script}" defer></script>` : ""}
</head>
<body class="${prefix}-root" style="margin:0">
${renderPattern(p, { components, prefix, identities, keep })}
</body>
</html>
`
}


const layoutCss = readFileSync(path.join(TEMPLATES, "layout.css"), "utf8")
/** classes the layout blocks define (lay-…), baked into check.mjs */
export const LAYOUT_CLASSES = [...new Set([...layoutCss.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.(lay-[\w-]+)/g)].map((m) => m[1]))].sort()


// ------------------------------------------------------------------ SKILL.md 正文（12-21 新结构：规范在正文里，组件按命令取）

/** 设计手册：去掉标题行和「文件地图」类小节（按内容认：一节里指向本包文件路径 2 处以上），标题降一级放进 SKILL.md 的「设计手册」下。
 *  模型不翻文件，组件和样式都用命令取，告诉它文件在哪反而会引它去读 */
const PKG_FILE = /`[^`]*(?:SKILL\.md|README\.md|index\.md|tokens\/|components\/|patterns\/|layout\/|scripts\/|check\.mjs)[^`]*`/g
const manualMd = (readme: string) =>
  readme.replace(/^# .*\n+/, "").split(/^(?=## )/m).filter((sec) => (sec.match(PKG_FILE)?.length ?? 0) < 2).join("").trim().replace(/^(#{2,5}) /gm, "#$1 ")

/** 页面里能写的 Token 名：组合值 Token（如字体样式）在 tokens.css 里拆成 <名字>-<属性> */
const varNames = (n: string, t: Token) =>
  typeof t.$value === "object" && t.$value ? Object.keys(t.$value).map((k) => `${n}-${k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}`) : [n]

/** Token 一览：语义 Token 按分组列名字（尺寸类带值，方便按大小挑），基础色板只列范围 */
function tokenIndexMd(src: Source) {
  const doc = src.tokens!
  const prim: string[] = [], lines: string[] = []
  const VALUED = new Set(["spacing", "size", "radius", "typography", "border"])
  for (const g of [...doc.groups].sort((a, b) => a.order - b.order)) {
    const list = Object.entries(doc.tokens).filter(([, t]) => t.group === g.id)
    if (!list.length) continue
    if (list.every(([, t]) => t.tier === "primitive")) {
      const names = list.flatMap(([n, t]) => varNames(n, t))
      prim.push(`${g.label}（\`${names[0]}\`${names.length > 1 ? ` … \`${names[names.length - 1]}\`` : ""}）`)
      continue
    }
    const item = ([n, t]: [string, Token]) => {
      const v = typeof t.$value === "string" ? tokenText(resolve(doc.tokens, n)) : ""
      return varNames(n, t).map((x) => `\`${x}\`${VALUED.has(g.category) && v && v.length <= 24 && x === n ? ` ${v}` : ""}`).join("、")
    }
    lines.push(`- **${g.label}**：${list.map(item).join("、")}`)
  }
  if (prim.length) lines.push(`- **基础色板**（不直接用于界面控件，语义 Token 没有合适的才用）：${prim.join("；")}`)
  return lines.join("\n")
}

/** 间距怎么选：源规范写了每档用途就列出来；没写就指向 Token 里的间距分组 */
function spacingInline(src: Source) {
  const doc = src.tokens!
  const groups = doc.groups.filter((g) => g.category === "spacing").sort((a, b) => a.order - b.order)
  const list = groups.flatMap((g) => Object.entries(doc.tokens).filter(([, t]) => t.group === g.id))
  if (!list.length) return "本设计系统没有登记间距 Token，从上面「Token」的尺寸类里选。"
  if (!list.some(([, t]) => t.description)) return `用上面「Token」里${groups.map((g) => `「${g.label}」`).join("")}的 Token。源规范没写每档的用途：相关的元素间距小，不相关的分组之间间距大。`
  return list.map(([n, t]) => `\`--${n}\` ${tokenText(resolve(doc.tokens, n))}${t.description ? `（${t.description}）` : ""}`).join("、")
}

function patternReadme(p: Pattern) {
  const list = (title: string, items?: string[]) => (items?.length ? [`## ${title}`, "", ...items.map((x) => `- ${x}`), ""] : [])
  return [`# ${p.name}`, "", p.docs.summary, "", ...list("适用", p.docs.useWhen), ...list("结构", p.docs.structure), ...list("规则", p.docs.rules), "## 起点", "", "用 `cp` 复制 [template.html](template.html)，只编辑内容区开始 / 结束注释之间的部分。", ""].join("\n")
}

/** 排版积木表：直接取 layout.md 的「积木」表（所有设计系统共用） */
const layoutTableMd = () => (readFileSync(path.join(TEMPLATES, "layout.md"), "utf8").match(/^## 积木\n([\s\S]*?)(?=^## )/m)?.[1] ?? "").trim()

/** 只在 html / body / :root 上的「禁止整页滚动」：预览框用的，放进真实页面会把超出一屏的内容截掉，Agent 样式里去掉 */
const SCROLL_LOCK = /^overflow(-x|-y)?$/
const docSel = (sel: string) => sel.split(",").every((x) => /^(html|body|:root)$/.test(x.trim()))
const pageSafe = (rules: StyleRule[]) =>
  rules.map((r) => (docSel(r.selector) ? { ...r, declarations: r.declarations.filter((d) => !(SCROLL_LOCK.test(d.prop) && /^(hidden|clip)\b/.test(d.value.trim()))) } : r))

// ------------------------------------------------------------------ build

export function build(src: Source, opts: BuildOptions): BuildResult {
  const sys = src.system!, doc = src.tokens!
  const prefix = sys.prefix, cssFile = `${prefix}.css`
  const comps = ordered(src.components, src.componentIndex)
  const pats = ordered(src.patterns, src.patternIndex)
  const components = new Map(src.components.map((c) => [c.data.id, c.data]))
  const identities = identitiesOf(src.components.map((c) => c.data))
  const want = (id: string) => !opts.only || opts.only.includes(id)
  const files = new Map<string, string>()
  // 12-09 交互对照表：从片段差异算出点一下切换哪些类名，Agent 包里的通用交互脚本按它工作
  const ix: Interactions = computeInteractions(comps.map((x) => x.item), { prefix, identities, keep: src.vendoredClasses, baseRules: src.styles?.rules ?? [] })
  const interactFile = `${prefix}-interact.js`
  const put = (p: string, s: string) => files.set(p, s)
  const guide = (target: string) =>
    (src.guides?.docs ?? []).filter((d) => d.targets.includes(target)).map((d) => fillTokens(src.guideFiles[d.file] ?? "", doc.tokens)).join("\n\n")

  // ---- site/
  const tcss = tokensCss(doc, sys.themes) + tokenAliasesCss(doc, opts.version)
  // W11: deprecated components keep their styles (old pages) but leave the Agent's catalog, snippets and skeleton lists
  const live = comps.filter((x) => x.item.status !== "deprecated")
  put("site/token.css", tcss)
  put("site/token.json", json(tokenView(src)))
  put("site/design.md", guide("site.overview"))
  put("site/preview.css", [src.vendoredCss ?? "", rulesCss(src.styles?.rules ?? []) + keyframesCss(src.styles?.keyframes), ...comps.map((x) => rulesCss(x.item.styles.rules)), ...pats.map((x) => rulesCss(x.item.styles?.rules ?? []))].join(""))
  const catLabels = (list: { cat: { label: string } }[]) => [...new Set(list.map((x) => x.cat.label))]
  put("site/components/index.json", json({ groups: catLabels(comps), items: comps.map((x) => `${x.cat.label}/${x.item.id}/spec.json`) }))
  put("site/patterns/index.json", json({ groups: catLabels(pats), items: pats.map((x) => `${x.cat.label}/${x.item.id}/spec.json`) }))
  for (const { cat, item: c } of comps) {
    if (!want(c.id)) continue
    const dir = `site/components/${cat.label}/${c.id}`
    put(`${dir}/spec.json`, json(componentSpec(c, cat.label, src)))
    put(`${dir}/preview.json`, json(componentMatrix(c)))
    put(`${dir}/${c.name}-${c.enName}.html`, componentPreviewHtml(c, src))
  }
  for (const { cat, item: p } of pats) {
    if (!want(p.id)) continue
    const dir = `site/patterns/${cat.label}/${p.id}`
    put(`${dir}/spec.json`, json({ name: p.id, title: p.name, id: p.id, group: cat.label, summary: p.docs.summary, useWhen: p.docs.useWhen ?? [], structure: p.docs.structure ?? [], rules: p.docs.rules ?? [], preview: { file: `${p.name}.html` } }))
    put(`${dir}/${p.name}.html`, patternPreviewHtml(p, src))
  }

  // ---- mappings (keyed by component id)
  const mappings = Object.fromEntries(
    comps.filter((x) => x.item.design?.pixso).map(({ item: c }) => {
      const owner = [...classesOf(c.styles.rules[0]?.selector ?? "")][0]
      const ic = c.design!.pixso!.identityClass
      return [c.id, { ...c.design!.pixso!, component: c.id, name: c.enName, folder: c.enName, rootClass: owner ? `${prefix}-${owner}` : null, identityClass: ic ? `${prefix}-${ic}` : null }]
    }),
  )
  put("site/pixso/mappings.json", json(mappings))
  put("agent/mappings.json", json(mappings))

  // ---- agent/
  const vendored = !!src.vendoredCss
  const agentCss = [
    // W14: a vendored library's compiled stylesheet (e.g. Tailwind) goes in as is, before everything else
    ...(vendored ? [`${src.vendoredCss.trim()}\n`] : []),
    // the page root class carries the body typography, so pages that render inside another app still get it
    // 预览里定格用的状态类（.btn.primary.hover）在页面上要变成真实交互（:hover / :active）：公共样式按用到它的组件生成孪生规则，
    // 紧跟在原规则后面，覆盖关系和预览一致
    rulesCss(pageSafe(src.styles?.rules ?? []).map((r) => (r.selector.trim() === "body" ? { ...r, selector: "body,.root" } : r)), { prefix, twinOf: ((t) => (i: number) => t.get(i))(baseTwins(src.styles?.rules ?? [], comps.map((x) => x.item)).twins) }),
    // keyframe names stay as written: animation values reference them by name
    keyframesCss(src.styles?.keyframes),
    ...comps.map((x) => rulesCss(aliasRules(x.item.styles.rules, classAliases(x.item, opts.version)), x.item.styles.mode === "vendored" ? {} : ((r) => ({ prefix, pseudo: r.map, important: r.important }))(interactionClasses(x.item, [...x.item.styles.rules, ...(src.styles?.rules ?? [])])))),
    ...pats.map((x) => rulesCss(x.item.styles?.rules ?? [], { prefix })),
    // 片段只是外观（div/span 画的输入框）时：页面在外观里放原生 input，这里只给它做外观重置（不带颜色）
    inputResetCss(ix, `${prefix}-root`),
  ].join("")
  // 选项的悬停 / 按下 / 焦点只加在指示器上（设计系统没定义时）；判断「已定义」看上面整份样式
  const agentCssAll = agentCss + optionFeedbackCss(ix, agentCss, vendored ? "" : prefix)
  // first line = design system + version: SKILL.md compares it with the copy in the artifact folder and re-copies when different,
  // so sessions pick up a newly published version (tokens, components and styles) on their next generation
  const stamp = (what: string) => `/* ${sys.name} ${opts.version} · ${what} */\n`
  put(`agent/components/${cssFile}`, stamp("组件样式") + agentCssAll)
  put("agent/tokens/tokens.css", stamp("Token") + tcss)
  put("agent/components/interactions.json", json(ix))
  put(`agent/components/${interactFile}`, readFileSync(path.join(TEMPLATES, "interact.js"), "utf8")
    .replace("__STAMP__", `${sys.name} ${opts.version} · 交互脚本`).replace("__DATA__", JSON.stringify({ prefix: ix.prefix, kinds: ix.kinds.map(({ from, components, ...k }) => k), focus: ix.focus }))
    .replace(/__NAME__/g, sys.name).replace(/__FILE__/g, interactFile))
  // 给人和 MCP 读取工具（ds_get_guide / ds_get_pattern）用的说明放在 docs/，不进 Skill 包
  put("docs/README.md", guide("agent.readme"))
  // 排版积木：所有设计系统共用，只管排列，不带视觉样式。
  // 12-21：Agent 包只放模型和命令要用的东西；给人看的说明（手册、Token 表、积木 / 骨架 / 组件目录说明、通用原则）已整理进 SKILL.md，设计系统网站上也有，不再放进 Skill 包
  put("agent/layout/layout.css", stamp("排版积木") + layoutCss)
  const linked = new Set(Object.keys(mappings))
  const byCat = new Map<string, typeof comps>()
  for (const x of live) byCat.set(x.cat.label, [...(byCat.get(x.cat.label) ?? []), x])
  for (const { cat, item: c } of live) {
    if (!want(c.id)) continue
    put(`agent/components/${c.enName}/README.md`, componentReadme(c, cat.label, prefix, src, identities))
    put(`agent/components/${c.enName}/snippets.html`, snippetsHtml(c, prefix, cssFile, identities, src.vendoredClasses, doc.tokens))
  }
  if (pats.length) {
    for (const { item: p } of pats) {
      if (!want(p.id)) continue
      put(`docs/patterns/${p.id}/README.md`, patternReadme(p))
      put(`agent/patterns/${p.id}/template.html`, patternTemplate(p, prefix, cssFile, components, identities, src.vendoredClasses, interactFile))
    }
  }

  // check.mjs with this release's lists baked in
  const own = vendored ? agentCss.slice(src.vendoredCss.trim().length + 1) : agentCss
  const classes = [...new Set([`${prefix}-root`, ...own.replace(/\{[^}]*\}/g, "{}").split("}").flatMap((r) => [...classesOf(r.split("{")[0])]), ...src.vendoredClasses])].sort()
  const checkData = {
    prefix: `${prefix}-`, rootClass: `${prefix}-root`, cssFile,
    tokens: Object.keys(doc.tokens).flatMap((n) => (typeof doc.tokens[n].$value === "string" ? [n] : Object.keys(doc.tokens[n].$value as object).map((k) => `${n}-${k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}`))).sort(),
    localVars: [...new Set([...agentCss.matchAll(/(?:^|[{;])\s*--([\w-]+)\s*:/g)].map((m) => m[1]))].sort(),
    classes, layoutClasses: LAYOUT_CLASSES, frozen: FROZEN.map((f) => `${prefix}-${f}`), vendored,
    // W11: old names still render (aliases) but new pages must use the new ones; deprecated components must not be used
    renamed: {
      tokens: tokenAliases(doc, opts.version),
      classes: Object.fromEntries(comps.flatMap((x) => Object.entries(classAliases(x.item, opts.version)).map(([o, n]) => [`${prefix}-${o}`, `${prefix}-${n}`]))),
    },
    deprecated: Object.fromEntries(comps.filter((x) => x.item.status === "deprecated").flatMap((x) => {
      const root = /^\.([A-Za-z_][\w-]*)/.exec(x.item.styles.rules[0]?.selector.trim() ?? "")?.[1]
      return root ? [[`${prefix}-${root}`, `${x.item.name} ${x.item.enName}`]] : []
    })),
    // 交互：页面用了对照表里的组件就要引入交互脚本；片段只是外观时，输入类组件里要放原生控件
    interact: { file: interactFile, compounds: [...new Map(ix.kinds.flatMap((k) => selectorClasses([k.target, k.item ?? ""].filter(Boolean).join(","))).map((x) => [x.join(" "), x])).values()] },
    inputs: ix.inputs,
    // 选项的点击区域（整个带文字的选项）：页面给它加悬停底色会让整行变灰，提醒改成只作用于指示器
    optionItems: [...new Map(optionKinds(ix).flatMap((k) => selectorClasses(k.item!)).map((x) => [x.join(" "), x])).values()],
    mappings: Object.fromEntries(Object.entries(mappings).map(([id, m]) => [id, { fileKey: m.fileKey, nodeId: m.nodeId, name: m.name, folder: m.folder, rootClass: m.rootClass, identityClass: m.identityClass }])),
  }
  put("agent/scripts/check.mjs", readFileSync(path.join(TEMPLATES, "check.mjs"), "utf8")
    .replace("__DATA__", JSON.stringify(checkData)).replace(/__NAME__/g, sys.name).replace(/__KIT__/g, KIT_VERSION)
    .replace(/__PREFIX__/g, `${prefix}-`).replace(/__CSS__/g, cssFile).replace(/__ROOT__/g, `${prefix}-root`))

  // SKILL.md + OCTO_DESIGN_SYSTEM.json
  const dirName = skillNameOf(sys.id)
  const t = sys.texts
  const rules = (sys.domainRules ?? []).filter((r) => r.scope !== "paradigm").map((r) => `- ${r.text}`)
  const idRule = Object.values(mappings).filter((m) => m.identityClass).map((m) => `\`${m.identityClass}\`（${m.name}）`)
  if (idRule.length) rules.push(`- 识别类：页面里带 ${idRule.join("、")} 的元素就是对应组件，**每一个都要带该组件的关联属性**（从片段复制根元素属性），自己写的也一样。`)
  if (linked.size) rules.push(`- 已关联 Pixso 的组件（组件索引里标「Pixso」）：每一处都用 \`snippet\` 取的完整片段，**不要删改根元素的 \`data-ds-component\`、\`data-pixso-*\` 属性**，不要自己重写外层。`)
  const flows = sys.workflows ?? []
  // 意图规则唯一来源：SKILL.md「第一步」和登记文件 routing 用同一段
  const intents = intentRules(sys)
  const intentText = intentsMarkdown(intents)
  // 组件索引（每个组件一行）和 ds.mjs 的组件表：同一份
  const rootOf = (c: Component) => {
    if (c.styles.mode === "vendored") return ""
    const owner = [...classesOf(c.styles.rules[0]?.selector ?? "")][0]
    return owner ? `${prefix}-${owner}` : ""
  }
  const componentIndex = [...byCat].flatMap(([label, list]) => [`**${label}**`, "", "| 英文名 | 中文 | 是什么 / 什么时候用 | 根类名 |", "| --- | --- | --- | --- |",
    ...list.map(({ item: c }) => `| ${c.enName} | ${c.name} | ${c.docs.summary.replace(/\|/g, "/").replace(/\n/g, " ")}${linked.has(c.id) ? "（Pixso）" : ""} | ${rootOf(c) ? `\`${rootOf(c)}\`` : ""} |`), ""]).join("\n").trim()
  const patternsMd = pats.map(({ item: p }) => {
    const list = (title: string, items?: string[]) => (items?.length ? [`${title}：`, ...items.map((x) => `- ${x}`), ""] : [])
    return [`### ${p.name}（\`${p.id}\`）`, "", p.docs.summary, "", ...list("适用", p.docs.useWhen?.filter((x) => x.trim() !== p.docs.summary.trim())), ...list("结构", p.docs.structure), ...list("规则", p.docs.rules)].join("\n").trim()
  }).join("\n\n")
  const principles = readFileSync(path.join(TEMPLATES, "principles.md"), "utf8").replace(/^# .*\n+/, "").trim()
  put("agent/SKILL.md", renderTpl(readFileSync(path.join(TEMPLATES, "SKILL.md.tpl"), "utf8"), {
    dirName, skillDescription: t.skillDescription ?? t.summary, version: opts.version, name: sys.name,
    intro: fillTokens(t.intro ?? t.summary, doc.tokens),
    hasTemplates: pats.length > 0, noTemplates: pats.length === 0, patternIds: pats.map((x) => `\`${x.item.id}\``).join(" / "),
    // 页面脚本读勾选 / 选中结果用的状态类：从交互对照表取（选中、半选、展开），去重
    stateClasses: [...new Set(ix.kinds.flatMap((k) => [...(k.on?.classes ?? []).map((c) => `选中 ${c}`), ...(k.mixed?.classes ?? []).map((c) => `半选 ${c}`)]))].join("、"),
    interactSummary: interactionsSummary(ix, new Map(comps.map((x) => [x.item.id, x.item.name]))).join("；") || "（本设计系统的片段里没有找到可切换的状态类）",
    nativeInputs: ix.inputs.length > 0, inputNames: [...new Set(ix.inputs.map((x) => x.name.split(" ")[0]))].join("、"), assetDir: `${sys.id}-assets`, prefixMode: !vendored, tailwindMode: vendored, short: prefix, prefix: `${prefix}-`,
    extraRules: rules.join("\n"), intentRules: intentText,
    manual: manualMd(guide("agent.readme")), principles, tokenIndex: tokenIndexMd(src), layoutTable: layoutTableMd(), spacing: spacingInline(src), patterns: patternsMd, componentIndex,
  // 12-21：包里没有 README 了，源规范（骨架规则等）里写的「README『某节』」指的是设计手册，它现在就在本页
  }).replace(/[ \t]*README\s*「/g, "本页「"))
  const hoverSels = agentCssAll.replace(/\{[^}]*\}/g, "{}").split("}").map((r) => r.split("{")[0]).filter((x) => x.includes(":hover"))
  // 看组件默认片段里出现的类名：任何一个有 :hover 规则就算定义了（悬停常写在公共样式的子元素类上，不一定在组件自己的规则里）
  const hasHover = (c: Component) => {
    if (c.styles.mode === "vendored") return true
    const html = renderCombo(c, {}, { prefix, identities, keep: src.vendoredClasses, unframe: true }).html
    const used = new Set([...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/)).filter(Boolean))
    return hoverSels.some((s) => [...s.matchAll(/\.([\w-]+)/g)].some((m) => used.has(m[1])))
  }
  // 命令行：init（放样式、按骨架建页面）和 snippet（取组件用法和片段），本版的清单写在脚本里
  put("agent/scripts/ds.mjs", readFileSync(path.join(TEMPLATES, "ds.mjs"), "utf8").replace(/__NAME__/g, sys.name).replace("__DATA__", JSON.stringify({
    version: opts.version, assetDir: `${sys.id}-assets`, rootClass: `${prefix}-root`, contentStart: CONTENT_START, contentEnd: CONTENT_END,
    files: ["tokens/tokens.css", "layout/layout.css", `components/${cssFile}`, `components/${interactFile}`],
    patterns: pats.map((x) => x.item.id), frozen: vendored ? [] : FROZEN.map((f) => `${prefix}-${f}`),
    // hover：设计系统给这个组件定义了悬停效果没有（样式里有带它的类名的 :hover 规则）；没有时 snippet 会提示按 SKILL.md 的固定做法补
    components: live.map(({ item: c }) => ({ en: c.enName, zh: c.name, summary: c.docs.summary, hover: hasHover(c) })),
  })))
  const reg = JSON.parse(readFileSync(path.join(TEMPLATES, "OCTO_DESIGN_SYSTEM.template.json"), "utf8"))
  Object.assign(reg, {
    schema: "octo-design-system/0.1", id: sys.id, name: sys.name, version: opts.version, domain: sys.domain, summary: fillTokens(t.summary, doc.tokens),
    knowledge: { entry: "SKILL.md", tokensCss: "tokens/tokens.css", componentsCss: `components/${cssFile}`, interactScript: `components/${interactFile}`, interactions: "components/interactions.json", layoutCss: "layout/layout.css", ...(pats.length ? { patterns: "patterns" } : {}), cli: "scripts/ds.mjs", check: "scripts/check.mjs" },
    workflows: [
      { id: "generate-prototype", by: "platform", level: "L2", when: "生成或修改页面、组件的 HTML 原型" },
      { id: "spec-qa", by: "platform", level: "L1", when: `询问${sys.name}的颜色、字号、间距、组件用法` },
      ...flows.map((w) => ({ id: w.id, by: "source-skill", skill: w.skill, level: "L3", when: w.when, ...(w.note ? { note: w.note } : {}) })),
    ],
    source: { spec: sys.provenance?.importedFrom ?? "", converter: `octo-ds-kit ${KIT_VERSION}` },
    octo: { skillName: dirName, installTo: `~/.config/octo/skill/${dirName}/` },
  })
  reg.routing = { ...reg.routing, rules: intents, text: intentText }
  reg.loading.L1.example = (t.askExamples ?? []).join("、")
  reg.loading.L2.example = (t.makeExamples ?? []).join("、")
  reg.loading.L3.example = (t.specialExamples ?? []).join("、")
  put("agent/OCTO_DESIGN_SYSTEM.json", JSON.stringify(reg, null, 2) + "\n")

  const sorted = new Map([...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  return {
    files: sorted,
    stats: {
      components: comps.length, patterns: pats.length, combos: comps.reduce((n, x) => n + renderCombos(x.item, { attrs: false }).length, 0),
      tokens: Object.keys(doc.tokens).length, files: sorted.size, pixsoLinked: linked.size,
    },
  }
}
