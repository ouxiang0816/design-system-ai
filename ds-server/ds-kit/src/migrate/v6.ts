// W4 full migration: v6 / alpha GTS work dir -> standard source, every component, mechanically.
// Usage: migrateV6(<v6/alpha work dir>, <out source>, [prototype source]) — CLI: ds-kit migrate-v6
//
// Decisions (recorded in the tech spec):
//  - Ownership: a v6 CSS rule belongs to a component when its first class is used by exactly that one component;
//    rules whose first class is shared by several components (or by none) are base styles (shared primitives).
//  - Each component gets its own root class (its id; `<id>-box` if v6 already uses that name). The root's inline
//    style moves into that rule when it is identical in every combination and no base rule on the root sets the same property.
//  - Templates are inferred from the v6 combinations: identical structure -> one template with slots for what differs;
//    different structures -> one section per structure. Slot values are factored into data / propData / stateData,
//    and whatever an axis cannot explain becomes an override for that combination (why: 沿用 v6 预览).
//  - Every hard-coded size becomes a token (existing token with the same value in the right family, else a new one).
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Component, IndexFile, PatternNode, StyleRule, Token, Tokens, When } from "../core/types.ts"
import { escapeHtml, splitTopLevel, topLevelElements } from "../core/tpl.ts"
import { migratePrototype, normalizeV6Tokens } from "./prototype.ts"
import { isStorybookWorkDir, migrateStorybook } from "./storybook.ts"
import os from "node:os"
import { mkdtempSync } from "node:fs"
import { extractInlineStates } from "./states.ts"
import { renderCombos, splitList } from "../core/render.ts"


/**
 * Without a hand-refined prototype source, derive one from the v6 output alone (what a converter Skill run has):
 * system texts from _trace/agent.json, token values and references from data/token.json, the handbook from _agent/README.md.
 */
export function prototypeFromV6(LEGACY: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dskit-proto-"))
  const r = (p: string) => JSON.parse(readFileSync(path.join(LEGACY, p), "utf8"))
  const w = (rel: string, data: unknown) => { mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); writeFileSync(path.join(dir, rel), typeof data === "string" ? data : JSON.stringify(data, null, 2)) }
  const agent = r("_trace/agent.json")
  const v6 = r("data/token.json")
  normalizeV6Tokens(v6)
  const tokens: Record<string, { $value: string }> = {}
  for (const fam of ["color", "spacing", "radius", "typography", "shadow", "other"]) {
    for (const g of v6[fam]?.groups ?? []) for (const t of g.tokens ?? []) {
      if (t.token) t.token = t.token.replace(/^--/, "")
      if (t.ref) t.ref = t.ref.replace(/^--/, "")
      if (t.refs) for (const k of Object.keys(t.refs)) if (typeof t.refs[k] === "string") t.refs[k] = t.refs[k].replace(/^--/, "")
      if (!t.token || t.series || /[*\s]/.test(t.token) || tokens[t.token]) continue
      if (t.fontSize !== undefined) {
        if (t.refs?.fontSize === t.token || !t.refs) tokens[t.token] = { $value: t.fontSize }
        if (t.refs?.lineHeight && !tokens[t.refs.lineHeight]) tokens[t.refs.lineHeight] = { $value: String(t.lineHeight) }
        if (t.refs?.fontWeight && !tokens[t.refs.fontWeight]) tokens[t.refs.fontWeight] = { $value: String(t.fontWeight) }
        continue
      }
      if (typeof t.value !== "string") continue
      tokens[t.token] = { $value: t.ref ? `{${t.ref}}` : t.value }
    }
    for (const f of v6[fam]?.families ?? []) if (f.token) f.token = f.token.replace(/^--/, "")
    for (const f of v6[fam]?.families ?? []) if (f.token && !tokens[f.token]) tokens[f.token] = { $value: f.ref ? `{${f.ref}}` : f.stack }
  }
  w("tokens.json", { tokens })
  // hex colours in the system texts that equal the brand colour become {color-brand} (same rule as the guides)
  const brand = tokens["color-brand"]?.$value
  const brandHex = brand?.startsWith("{") ? tokens[brand.slice(1, -1)]?.$value : brand
  const refText = (t?: string) => (t && brandHex ? t.replace(new RegExp(brandHex.replace("#", "#?"), "gi"), "{color-brand}").replace(/`color-brand`（\{color-brand\}）/g, "`color-brand`（{color-brand}）") : t)
  w("system.json", { id: agent.id, name: agent.name, prefix: agent.short ?? agent.id, texts: { summary: refText(agent.summary), ...(agent.intro ? { intro: refText(agent.intro) } : {}) } })
  w("styles/base.json", { rules: [] })
  mkdirSync(path.join(dir, "components"), { recursive: true })
  if (existsSync(path.join(LEGACY, "_agent/README.md"))) w("guides/README.md", readFileSync(path.join(LEGACY, "_agent/README.md"), "utf8"))
  return dir
}

/** v6 / alpha work dir -> standard source, every component and page skeleton, mechanically. Returns the migration report. */
export function migrateV6(LEGACY: string, OUT: string, PROTO?: string, opts: { specName?: string } = {}) {
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"))
const write = (rel: string, data: unknown) => {
  const p = path.join(OUT, rel)
  mkdirSync(path.dirname(p), { recursive: true })
  writeFileSync(p, typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n")
}

// 1. system, tokens, guides: same as the prototype migration
if (existsSync(OUT)) rmSync(OUT, { recursive: true })
const protoDir = PROTO ?? prototypeFromV6(LEGACY)
const protoReport = migratePrototype(protoDir, LEGACY, OUT, opts) as { tokens?: { derived?: string[]; unmapped?: string[] } }
if (!PROTO) rmSync(protoDir, { recursive: true, force: true })
rmSync(path.join(OUT, "components"), { recursive: true, force: true })
// W14: Storybook previews + compiled Tailwind (v6 "tailwind" mode): components and skeletons from the captured renders
if (isStorybookWorkDir(LEGACY)) {
  rmSync(path.join(OUT, "patterns"), { recursive: true, force: true })
  return { tokens: read(path.join(OUT, "tokens.json")).tokens ? Object.keys(read(path.join(OUT, "tokens.json")).tokens).length : 0, ...migrateStorybook(LEGACY, OUT) }
}
const tokensDoc = read(path.join(OUT, "tokens.json")) as Tokens
const tokens = tokensDoc.tokens
const report: Record<string, unknown> = {}

// ------------------------------------------------------------------ literal sizes: kept as the source spec wrote them
// Decision 2026-12-03: a fixed number in the source (height: 48px, padding: 0 20px) stays a fixed number. The importer does not
// turn literals into tokens and does not link them to a token that happens to have the same value: only what the spec itself
// expresses with a token is a token. (Before: every literal became a token in the "尺寸（导入补全）" group.)
let literalsKept = 0
// rem is relative to the page's root font size: convert with the spec's own root size (v6 token.json remBase, default 16px)
// so the fixed size renders the same wherever the component is used (3rem → 48px). px / vh / vw stay as written.
const REM = (() => { try { return Number(read(path.join(LEGACY, "data/token.json")).remBase) || 16 } catch { return 16 } })()
/** Declaration values keep the spec's literals; rem becomes px; literals are counted for the import report. */
function tokenizeValue(_prop: string, value: string): string {
  return value.replace(/(?<![\w.#-])(-?)(\d*\.?\d+)(px|rem|vh|vw)(?![\w-])/g, (m, neg: string, num: string, unit: string) => {
    if (Number(num) === 0) return m
    literalsKept++
    return unit === "rem" ? `${neg}${+(Number(num) * REM).toFixed(4)}px` : m
  })
}
const tokenizeStyle = (style: string) =>
  style.split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
    const i = d.indexOf(":")
    return `${d.slice(0, i).trim()}:${tokenizeValue(d.slice(0, i).trim(), d.slice(i + 1).trim())}`
  }).join(";")

// ------------------------------------------------------------------ v6 CSS
type V6Rule = { selector: string; body: string; first?: string; joinable?: number }
const keyframes: { name: string; frames: { at: string; declarations: StyleRule["declarations"] }[] }[] = []
const atRulesDropped: string[] = []
/** Take nested at-rule blocks out of a stylesheet (the rule regex below only reads flat `selector{…}` blocks). */
function takeAtRules(text: string): string {
  let out = "", i = 0
  for (const m of text.matchAll(/@(-webkit-)?(keyframes|media|supports|container|layer)\b([^{]*)\{/g)) {
    if (m.index! < i) continue
    let depth = 1, j = m.index! + m[0].length
    for (; j < text.length && depth; j++) depth += text[j] === "{" ? 1 : text[j] === "}" ? -1 : 0
    const inner = text.slice(m.index! + m[0].length, j - 1)
    if (m[2] === "keyframes" && !m[1]) {
      const name = m[3].trim()
      if (!keyframes.some((k) => k.name === name))
        keyframes.push({ name, frames: [...inner.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((f) => ({ at: f[1].trim(), declarations: f[2].split(";").map((d) => d.trim()).filter(Boolean).map((d) => ({ prop: d.slice(0, d.indexOf(":")).trim(), value: d.slice(d.indexOf(":") + 1).trim() })) })) })
    } else if (!m[1]) atRulesDropped.push(`@${m[2]}${m[3]}`.trim())
    out += text.slice(i, m.index!)
    i = j
  }
  return out + text.slice(i)
}
const css = takeAtRules(readFileSync(path.join(LEGACY, "data/preview.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""))
// selector lists are split so each selector goes to its own owner (".radio.hov,.check.hov" -> Radio + Checkbox);
// neighbouring parts with the same owner are joined back afterwards
const v6Rules: V6Rule[] = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].flatMap((m, idx) =>
  splitList(m[1]).map((sel) => ({ selector: sel.trim(), body: m[2], first: /\.([A-Za-z_][\w-]*)/.exec(sel)?.[1], joinable: idx })),
)
// the source preview stylesheet may repeat token definitions (:root { --x: … }): tokens.json is the source of truth,
// so they do not go into base styles (and their px values must not be turned into import tokens)
const tokenDupes: string[] = []
for (const r of v6Rules)
  if (/^(:root|html)$/.test(r.selector))
    r.body = r.body.split(";").filter((d) => {
      const prop = d.slice(0, d.indexOf(":")).trim()
      if (prop.startsWith("--") && tokens[prop.slice(2)]) { tokenDupes.push(prop); return false }
      return true
    }).join(";")
// 预览页给整页加的「禁止滚动」（html / body 上的 overflow:hidden）是预览框用的，不是设计规范：进了基础样式，
// 用设计系统生成的真实页面超出一屏就滚不动。这里不收进基础样式（网站预览框自己会处理滚动）
const scrollLocks: string[] = []
for (const r of v6Rules)
  if (/^(:root|html|body)$/.test(r.selector))
    r.body = r.body.split(";").filter((d) => {
      const prop = d.slice(0, d.indexOf(":")).trim(), value = d.slice(d.indexOf(":") + 1).trim()
      if (/^overflow(-x|-y)?$/.test(prop) && /^(hidden|clip)\b/.test(value)) { scrollLocks.push(`${r.selector}{${prop}:${value}}`); return false }
      return true
    }).join(";")
v6Rules.splice(0, v6Rules.length, ...v6Rules.filter((r) => r.body.trim()))
// a declaration using a variable that nothing defines (var(--x) without fallback) is ignored by the browser anyway:
// it is dropped so the reference check does not reject the package; the look stays the same
const definedVars = new Set([...Object.keys(tokens), ...[...css.matchAll(/(?:^|[;{\s])--([\w-]+)\s*:/g)].map((m) => m[1])])
const droppedVars = new Map<string, number>()
const usesUndefined = (d: string) => {
  const miss = [...d.matchAll(/var\(\s*--([\w-]+)\s*\)/g)].map((m) => m[1]).filter((v) => !definedVars.has(v))
  for (const v of miss) droppedVars.set(v, (droppedVars.get(v) ?? 0) + 1)
  return miss.length > 0
}
const toRule = (r: V6Rule): StyleRule => ({
  selector: r.selector,
  declarations: r.body.split(";").map((d) => d.trim()).filter((d) => d && !usesUndefined(d)).map((d) => {
    const i = d.indexOf(":")
    const prop = d.slice(0, i).trim()
    return { prop, value: tokenizeValue(prop, d.slice(i + 1).trim()) }
  }),
})
const v6Classes = new Set(v6Rules.flatMap((r) => [...r.selector.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1])))
// v6 Agent-pack supplement (page skeleton, table/form/description helpers, interactive input helpers): shared by every
// page, so it is base style. It is written with the prefix; stored unprefixed like everything else.
const PREFIX = read(path.join(OUT, "system.json")).prefix as string
const unprefix = (x: string) => x.replace(new RegExp(`(^|[\\s."'])${PREFIX}-`, "g"), "$1")
const extraFile = path.join(LEGACY, "_agent/components.extra.css")
const extraRules: StyleRule[] = existsSync(extraFile)
  ? [...unprefix(readFileSync(extraFile, "utf8")).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => toRule({ selector: m[1].trim(), body: m[2] }))
  : []
const extraClasses = new Set(extraRules.flatMap((r) => [...r.selector.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1])))

// ------------------------------------------------------------------ v6 components
type V6Opt = { value: string; label: string }
type V6 = {
  component: string; default: Record<string, string | boolean>; html: string; note?: string
  variants?: { key: string; label: string; options: V6Opt[] }[]
  states?: { mode: "single"; key: string; label: string; options: V6Opt[] } | { mode: "toggles"; offLabel?: string; items: { key: string; label: string }[] }
  renders?: { when: Record<string, string | boolean>; html: string }[]
  exclude?: { when: Record<string, string | boolean>; why: string }[]
}
const SRC_DIR = path.join(LEGACY, "_trace/preview.src")
const quoteAttrs = (html: string) => html.replace(/(<[a-zA-Z][^>]*?\s(?:class|style))=([^\s"'>=`][^\s>]*)/g, '$1="$2"')
// previews drawn by calling the source library's render functions (`js`, HarmonyOS) or captured from Storybook (`story`)
// have no markup in preview.src: their renders are the combinations s5 embedded in the packed preview html (pv-data)
const packedRenders = (d: V6): V6["renders"] => {
  const dir = path.join(LEGACY, "data/components", d.component)
  const spec = existsSync(path.join(dir, "spec.json")) ? read(path.join(dir, "spec.json")) : {}
  const file = spec.preview?.file ? path.join(dir, path.basename(spec.preview.file)) : undefined
  const m = file && existsSync(file) ? /<script type="application\/json" id="pv-data">([\s\S]*?)<\/script>/.exec(readFileSync(file, "utf8")) : null
  if (!m) return undefined
  const data = JSON.parse(m[1]) as { combos: Record<string, { html: string }> }
  const typed = (k: string, v: string) => (typeof d.default?.[k] === "boolean" ? v === "true" : v)
  return Object.entries(data.combos).map(([key, c]) => ({
    when: Object.fromEntries(key.split("&").filter(Boolean).map((kv) => { const [k, v] = kv.split("="); return [k, typed(k, decodeURIComponent(v))] })),
    html: c.html,
  }))
}
const v6s = readdirSync(SRC_DIR).filter((f) => f.endsWith(".json")).sort().map((f) => {
  const d = read(path.join(SRC_DIR, f)) as V6
  if (!d.html && !d.renders?.length) {
    d.renders = packedRenders(d)
    const def = d.renders?.find((r) => Object.entries(d.default ?? {}).every(([k, v]) => r.when[k] === v))
    if (def) d.html = def.html
  }
  d.html = quoteAttrs(d.html ?? "")
  // 2. a component with a single look may list its one render without `when` (the default combination)
  for (const r of d.renders ?? []) { r.html = quoteAttrs(r.html); r.when ??= {} }
  return d
})
// 12-21：预览画廊。模型写预览时把一个组件的几种类型写成并列的 <div class="pv-item"><span class="cap">标题</span>…</div>，
// 转化没有按类型拆出 renders 时，整个画廊会被当成一个片段，连 pv-item / cap 外壳和「基础对话框 · 遮罩 · shadow-6」这类格标题一起进页面。
// 这里按格拆开：每格是一种类型，cap 是类型名，外壳和格标题只是预览说明，不进片段。
const galleryItems = (html: string): { cap: string; html: string }[] => {
  let tops = splitTopLevel(html.trim())
  // 整个画廊外面可能还套一层 <div class="… pv-gallery">：剥掉再看
  const g = tops.length === 1 ? /^<div\s[^>]*class="([^"]*)"[^>]*>([\s\S]*)<\/div>$/.exec(tops[0]) : null
  if (g && g[1].split(/\s+/).includes("pv-gallery")) tops = splitTopLevel(g[2].trim())
  if (!tops.length) return []
  const items: { cap: string; html: string }[] = []
  for (const t of tops) {
    const m = /^<div\s[^>]*class="([^"]*)"[^>]*>([\s\S]*)<\/div>$/.exec(t)
    if (!m || !m[1].split(/\s+/).includes("pv-item")) return []
    let inner = m[2].trim(), cap = ""
    const c = /^<span\s+class="cap"[^>]*>([\s\S]*?)<\/span>/.exec(inner)
    if (c) { cap = c[1].replace(/<[^>]+>/g, "").trim(); inner = inner.slice(c[0].length).trim() }
    if (!inner) return []
    items.push({ cap, html: inner })
  }
  return items
}
// identity classes for linked components (decision 2026-11-26): an element carrying one IS that component,
// so buttons inside Dialog, Drawer… and in page skeletons are tagged as Button and import into Pixso as Button
const IDENTITY: Record<string, string> = { button: "btn" }
const ID_OVERRIDE: Record<string, { id: string; enName: string }> = { "Dropdown-级联选择器": { id: "cascader", enName: "Cascader" } }
const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()
const classesIn = (html: string) => new Set([...html.matchAll(/\sclass="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/).filter(Boolean)))
const htmlsOf = (d: V6) => (d.renders?.length ? d.renders.map((x) => x.html) : [d.html])
// s5 freezes :hover / :focus / :active for the preview grid by copying the source rules onto preview-only attributes
// ([data-pv-hover]…). Where the migrated markup carries such an attribute (combinations read back from a packed preview)
// the rule is what shows the state and stays; where no markup carries it, the rule can never match and is dropped
// (the original pseudo-class rules are kept either way). A selector that names the attribute anywhere — :not([data-pv-hover])
// included — is such a copy.
const pvInMarkup = new Set(v6s.flatMap((d) => htmlsOf(d).flatMap((h) => [...h.matchAll(/\s(data-pv-[\w-]+)/g)].map((m) => m[1]))))
let previewOnlyDropped = 0
for (let k = v6Rules.length - 1; k >= 0; k--) {
  const need = [...v6Rules[k].selector.matchAll(/\[(data-pv-[\w-]+)/g)].map((m) => m[1])
  if (need.some((a) => !pvInMarkup.has(a))) { v6Rules.splice(k, 1); previewOnlyDropped++ }
}
const usedBy = new Map<string, Set<string>>()
for (const d of v6s) for (const c of new Set(htmlsOf(d).flatMap((h) => [...classesIn(h)]))) usedBy.set(c, new Set([...(usedBy.get(c) ?? []), d.component]))
const ownerOf = (r: V6Rule) => (r.first && usedBy.get(r.first)?.size === 1 ? [...usedBy.get(r.first)!][0] : undefined)

const join = (rs: V6Rule[]) =>
  rs.reduce<V6Rule[]>((acc, r) => {
    const last = acc[acc.length - 1]
    if (last && last.body === r.body && last.joinable === r.joinable) last.selector += `,${r.selector}`
    else acc.push({ ...r })
    return acc
  }, [])
// only parts that came from one v6 rule may be joined again: two source rules with the same body stay apart
// (joining "::-webkit-x" and "::-moz-x" into one list would make the browser drop both)
const specificity = (sel: string) => {
  const t = sel.replace(/::?[\w-]+\([^)]*\)/g, (x) => (x.startsWith("::") ? " e" : " .c")).replace(/::[\w-]+/g, " e")
  return [(t.match(/#[\w-]+/g) ?? []).length, (t.match(/\.[\w-]+|\[[^\]]*\]|:[\w-]+/g) ?? []).length, (t.replace(/[.#:][\w-]+|\[[^\]]*\]/g, "").match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) ?? []).length]
}
const cmpSpec = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
const classSet = (sel: string) => new Set([...sel.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]))
// shorthands count as the longhands they set ("font" and "font-size" fight over the same property)
const SHORTHAND: Record<string, string[]> = {
  font: ["font-size", "font-family", "font-weight", "font-style", "line-height"],
  background: ["background-color", "background-image"],
  border: ["border-color", "border-width", "border-style"],
  padding: ["padding-top", "padding-right", "padding-bottom", "padding-left", "padding-inline", "padding-block"],
  margin: ["margin-top", "margin-right", "margin-bottom", "margin-left", "margin-inline", "margin-block"],
}
const propSet = (body: string) => new Set(body.split(";").map((d) => d.slice(0, d.indexOf(":")).trim()).filter(Boolean).flatMap((p) => [p, ...(SHORTHAND[p] ?? [])]))
// the last compound of a selector (the element it styles) has no class: it can hit any component's elements
const classlessKey = (sel: string) => !/\.[A-Za-z_][\w-]*[^\s>+~]*$/.test(sel.trim()) && /\[[^\]]+\][^\s>+~]*$/.test(sel.trim())
// Which rules can style the same element is read from the components' own markup (every combination), not guessed from
// the selectors alone: ".cascader-option-icon" and ".icon-svg" share no class but sit on the same <span>.
const elemsOf = new Map<string, Set<string>[]>()
const markupOf = new Map<string, Set<string>>()
for (const d of v6s) {
  const els = htmlsOf(d).flatMap((h) => [...h.matchAll(/\sclass="([^"]*)"/g)].map((m) => new Set(m[1].split(/\s+/).filter(Boolean))))
  elemsOf.set(d.component, els)
  markupOf.set(d.component, new Set(els.flatMap((e) => [...e])))
}
const stripFns = (sel: string) => { let s = sel, prev = ""; while (s !== prev) { prev = s; s = s.replace(/::?[\w-]+\([^()]*\)/g, "") } return s }
// classes the selector requires (anything inside :not() / :where() / :has() is ignored)
const required = (sel: string) => [...stripFns(sel).matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1])
// classes of the element the selector styles (its last compound)
const subjectOf = (sel: string) => { const parts = stripFns(sel).trim().split(/\s*[\s>+~]\s*/); return [...parts[parts.length - 1].matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]) }
// can a and b style one element of this component? unknown subject (tag / attribute only) → fall back to shared classes
const sameElementIn = (comp: string, a: string, b: string) => {
  const mk = markupOf.get(comp)!
  if (![...required(a), ...required(b)].every((c) => mk.has(c))) return false
  const sa = subjectOf(a), sb = subjectOf(b)
  if (!sa.length || !sb.length) return [...classSet(a)].some((c) => classSet(b).has(c)) || classlessKey(a) || classlessKey(b)
  return elemsOf.get(comp)!.some((e) => sa.every((c) => e.has(c)) && sb.every((c) => e.has(c)))
}
const sameElementAnywhere = (a: string, b: string) => [...markupOf.keys()].some((comp) => sameElementIn(comp, a, b))
const overlap = (a: V6Rule, b: V6Rule) => { const pa = propSet(a.body); return [...propSet(b.body)].some((p) => pa.has(p)) }
const raised: string[] = []
const copies = new Map<string, V6Rule[]>()
for (const [i, r] of v6Rules.entries()) {
  if (ownerOf(r)) continue
  const spec = specificity(r.selector)
  // earlier rules that move into a component (so after this one) and fought it with equal weight on the same element
  const lostTo = v6Rules.slice(0, i).filter((o) => ownerOf(o) && cmpSpec(specificity(o.selector), spec) === 0 && overlap(o, r) && sameElementIn(ownerOf(o)!, o.selector, r.selector))
  if (!lostTo.length) continue
  const last = classlessKey(r.selector) ? undefined : [...r.selector.matchAll(/\.([A-Za-z_][\w-]*)/g)].pop()
  // raising its weight is only safe when no rule that beat it in the source would now lose to it
  const up = [spec[0], spec[1] + 1, spec[2]]
  const overturns = (t: V6Rule, j: number) => {
    if (j === i || !overlap(t, r)) return false
    const st = specificity(t.selector)
    const wonBefore = cmpSpec(st, spec) > 0 || (cmpSpec(st, spec) === 0 && j > i)
    return wonBefore && cmpSpec(st, up) <= 0 && sameElementAnywhere(t.selector, r.selector)
  }
  if (last && !v6Rules.some(overturns)) {
    const at = last.index! + last[0].length
    raised.push(r.selector)
    r.selector = `${r.selector.slice(0, at)}.${last[1]}${r.selector.slice(at)}`
    continue
  }
  // otherwise each of those components gets its own copy, in source order, limited to its own elements (see scopeCopy)
  for (const o of lostTo) {
    const owner = ownerOf(o)!
    if (!copies.get(owner)?.includes(r)) copies.set(owner, [...(copies.get(owner) ?? []), r])
  }
}
// A copied shared rule must only reach the component it was copied for, and weigh what the original weighs:
// ":is(<selector>):where(.<root>, .<root> *)" — :is() keeps the selector's own weight, :where() adds none, and the
// selector no longer starts with the shared class (so the class does not become this component's own class).
const scopeCopy = (sel: string, root: string) => {
  const pe = /(::[\w-]+(?:\([^)]*\))?)$/.exec(sel.trim())
  const body = pe ? sel.trim().slice(0, pe.index) : sel.trim()
  return `:is(${body}):where(.${root}, .${root} *)${pe ? pe[1] : ""}`
}
const baseRules = join(v6Rules.filter((r) => !ownerOf(r))).map(toRule)
write("styles/base.json", { $schema: "octo-styles/1", rules: [...baseRules, ...extraRules], ...(keyframes.length ? { keyframes } : {}) })
const baseProps = (classes: string[]) =>
  new Set(baseRules.filter((r) => [...r.selector.matchAll(/\.([A-Za-z_][\w-]*)/g)].some((m) => classes.includes(m[1]))).flatMap((r) => r.declarations.map((d) => d.prop)))

// ------------------------------------------------------------------ HTML tokens and template inference
type Tok = { k: "open"; tag: string; attrs: [string, string | null][]; self: boolean } | { k: "close"; tag: string } | { k: "text"; text: string } | { k: "comment"; text: string }
const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
function tokenize(html: string): Tok[] {
  const out: Tok[] = []
  const ATTR = /([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"'=<`]+)))?/g
  for (const m of html.matchAll(/<!--([\s\S]*?)-->|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"'=<`]+))?)*)\s*(\/?)>|([^<]+)|(<)/g)) {
    if (m[1] !== undefined) { out.push({ k: "comment", text: m[1] }); continue }
    m.splice(1, 1)
    if (m[6] !== undefined) throw new Error(`无法解析的 HTML：${html.slice(m.index!, m.index! + 60)}`)
    if (m[5] !== undefined) out.push({ k: "text", text: decode(m[5]) })
    else if (m[1]) out.push({ k: "close", tag: m[2] })
    else out.push({ k: "open", tag: m[2], attrs: [...m[3].matchAll(ATTR)].map((a) => { const v = a[2] ?? a[3] ?? a[4]; return [a[1], v === undefined ? null : decode(v)] as [string, string | null] }), self: !!m[4] })
  }
  return out
}
const sig = (ts: Tok[]) => ts.map((t) => (t.k === "open" ? `<${t.tag} ${t.attrs.map((a) => a[0]).join(" ")}>` : t.k === "close" ? `</${t.tag}>` : t.k === "comment" ? `<!--${t.text}-->` : "T")).join("")

type Combo = { when: When; toks: Tok[] }
/** Build a template + per-combo slot values. Values are decoded strings or booleans (section flags). */
function infer(combos: Combo[]) {
  const groups: Combo[][] = []
  const bySig = new Map<string, Combo[]>()
  for (const c of combos) {
    const s = sig(c.toks)
    if (!bySig.has(s)) bySig.set(s, []), groups.push(bySig.get(s)!)
    bySig.get(s)!.push(c)
  }
  const values = new Map<Combo, Record<string, unknown>>(combos.map((c) => [c, {}]))
  let n = 0
  const slot = (kind: string) => `${kind}${++n}`
  const parts = groups.map((g, gi) => {
    const flag = groups.length > 1 ? `shape${gi + 1}` : undefined
    for (const c of combos) if (flag) values.get(c)![flag] = g.includes(c)
    let tpl = ""
    g[0].toks.forEach((t, i) => {
      if (t.k === "close") return void (tpl += `</${t.tag}>`)
      if (t.k === "comment") return void (tpl += `<!--${t.text}-->`)
      if (t.k === "text") {
        const vs = g.map((c) => (c.toks[i] as { text: string }).text)
        if (vs.every((v) => v === vs[0])) return void (tpl += escapeHtml(vs[0]))
        const k = slot("text")
        g.forEach((c, j) => (values.get(c)![k] = vs[j]))
        return void (tpl += `{{${k}}}`)
      }
      tpl += `<${t.tag}`
      t.attrs.forEach(([name], ai) => {
        const vs = g.map((c) => (c.toks[i] as { attrs: [string, string | null][] }).attrs[ai][1])
        if (vs.every((v) => v === null)) return void (tpl += ` ${name}`)
        if (vs.every((v) => v === vs[0])) return void (tpl += ` ${name}="${escapeHtml(vs[0])}"`)
        if (name === "class") {
          const lists = vs.map((v) => (v ?? "").split(/\s+/).filter(Boolean))
          const common = lists[0].filter((x) => lists.every((l) => l.includes(x)))
          const k = slot("cls")
          g.forEach((c, j) => (values.get(c)![k] = lists[j].filter((x) => !common.includes(x)).join(" ")))
          return void (tpl += ` class="${[...common, `{{${k}}}`].join(" ")}"`)
        }
        const k = slot(name === "style" ? "style" : "attr")
        g.forEach((c, j) => (values.get(c)![k] = vs[j] ?? ""))
        tpl += ` ${name}="{{${k}}}"`
      })
      tpl += t.self ? "/>" : ">"
    })
    return flag ? `{{#${flag}}}${tpl}{{/${flag}}}` : tpl
  })
  return { template: parts.join(""), values }
}

/** Factor slot values into data / propData / stateData / overrides. undefined = don't care (slot of another shape). */
function factor(combos: Combo[], values: Map<Combo, Record<string, unknown>>, axes: string[], stateKey: string) {
  const keys = [...new Set(combos.flatMap((c) => Object.keys(values.get(c)!)))].sort()
  const data: Record<string, unknown> = {}
  const axisData: Record<string, Record<string, Record<string, unknown>>> = Object.fromEntries(axes.map((a) => [a, {}]))
  const overrides = new Map<Combo, Record<string, unknown>>()
  for (const k of keys) {
    const defined = combos.filter((c) => values.get(c)![k] !== undefined)
    const v = (c: Combo) => values.get(c)![k]
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
    if (defined.every((c) => same(v(c), v(defined[0])))) { data[k] = v(defined[0]); continue }
    // pick the axis whose majority value per axis value explains the most combos
    let best: { axis: string; map: Map<string, unknown>; hits: number } | undefined
    for (const a of axes) {
      const map = new Map<string, unknown>()
      for (const val of new Set(defined.map((c) => c.when[a]))) {
        const counts = new Map<string, number>()
        for (const c of defined.filter((c) => c.when[a] === val)) counts.set(JSON.stringify(v(c)), (counts.get(JSON.stringify(v(c))) ?? 0) + 1)
        map.set(val, JSON.parse([...counts].sort((x, y) => y[1] - x[1])[0][0]))
      }
      const hits = defined.filter((c) => same(map.get(c.when[a]), v(c))).length
      if (!best || hits > best.hits || (hits === best.hits && a === stateKey && false)) best = { axis: a, map, hits }
    }
    for (const [val, x] of best!.map) (axisData[best!.axis][val] ??= {})[k] = x
    for (const c of defined) if (!same(best!.map.get(c.when[best!.axis]), v(c))) overrides.set(c, { ...(overrides.get(c) ?? {}), [k]: v(c) })
  }
  return { data, axisData, overrides }
}

// ------------------------------------------------------------------ components
const INTERACTION: Record<string, "hover" | "active" | "focus"> = { hover: "hover", pressed: "active", focus: "focus" }
const TOGGLE_STATES = new Set(["hover", "disabled", "focus", "pressed"])
const mappings = existsSync(path.join(LEGACY, "data/pixso/mappings.json")) ? read(path.join(LEGACY, "data/pixso/mappings.json")) : {}
const categories = new Map<string, string[]>()
const exceptions: { component: string; kind: string; detail: string }[] = []
// 12-21：基础样式里已经有 .<id> 规则的组件（根类因此改成 <id>-box）。记下它的预览片段有没有用这套类，最后和页面骨架对照
const baseClassOwners: { en: string; id: string; usesBase: boolean }[] = []
const patternClasses = new Set<string>()
// spec.json doc items come as { text } (GTS, ICT), plain strings or { name, desc } (HarmonyOS standard model)
type DocItem = string | { text?: string; name?: string; desc?: string; part?: string; t?: string }
const docText = (x: DocItem): string =>
  typeof x === "string" ? x : x.text ?? x.t ?? ([x.name ?? x.part, x.desc].filter(Boolean).join("：") || "")
for (const [v, n] of droppedVars) exceptions.push({ component: "基础样式", kind: "未定义的变量", detail: `源预览样式里 ${n} 处用了不存在的变量 --${v}，浏览器本就忽略这些声明；迁移时删去，显示不变` })
if (tokenDupes.length) exceptions.push({ component: "基础样式", kind: "重复的 Token 定义", detail: `源预览样式在 :root 里重复定义了 ${tokenDupes.length} 个 Token，值以 Token 为准，没有放进基础样式` })
const perComponent: Record<string, unknown> = {}
const comboMap: Record<string, { key: string; when: When; v6: string }[]> = {}
const s = (v: unknown) => String(v)

// a spec without component categories has data/components/<英文名>/; those components share one category
const DEFAULT_CATEGORY = "组件"
const migrated: { c: Component; rootClass: string }[] = []
const partsOf = (ref: string) => { const xs = ref.split("/"); return { en: xs.pop()!, dir: xs.join("/") } }
for (const d of v6s) {
  const { en, dir } = partsOf(d.component)
  const cat = dir || DEFAULT_CATEGORY
  const { id, enName } = ID_OVERRIDE[en] ?? { id: kebab(en), enName: en }
  const spec = read(path.join(LEGACY, "data/components", dir, en, "spec.json"))
  const rootClass = v6Classes.has(id) || extraClasses.has(id) ? `${id}-box` : id
  if (rootClass !== id) baseClassOwners.push({ en, id, usesBase: htmlsOf(d).some((h) => new RegExp(`class="(?:[^"]*\\s)?${id}(?:\\s|")`).test(h)) })

  // axes
  const props: Component["props"] = (d.variants ?? []).map((v) => ({ key: v.key, label: v.label, values: v.options, default: s(d.default[v.key] ?? v.options[0].value) }))
  let states: Component["states"] = { key: "state", label: "状态", default: "default", values: [{ value: "default", label: "默认" }] }
  let whenOf = (w: Record<string, string | boolean>): When | undefined => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, s(v)]))
  const waivers: { code: string; why: string }[] = []
  if (d.states?.mode === "single" && !d.states.options.some((o) => o.value === "hover")) {
    // "states" without any interaction (步骤状态、时间轴节点状态…) are a variant axis, not interaction states
    const st = d.states
    props.push({ key: st.key, label: st.label, values: st.options, default: s(d.default[st.key] ?? st.options[0].value) })
    states = { key: "interaction", label: "交互状态", default: "default", values: [{ value: "default", label: "默认" }] }
    whenOf = (w) => ({ ...Object.fromEntries(Object.entries(w).map(([k, v]) => [k, s(v)])), interaction: "default" })
  } else if (d.states?.mode === "single") {
    const st = d.states
    states = { key: st.key, label: st.label, default: s(d.default[st.key] ?? st.options[0].value), values: st.options.map((o) => ({ ...o, ...(INTERACTION[o.value] ? { interaction: INTERACTION[o.value] } : {}) })) }
  } else if (d.states?.mode === "toggles") {
    const st = d.states
    const inter = st.items.filter((i) => TOGGLE_STATES.has(i.key))
    for (const t of st.items.filter((i) => !TOGGLE_STATES.has(i.key)))
      props.push({ key: t.key, label: t.label, values: [{ value: "false", label: st.offLabel ?? "否" }, { value: "true", label: t.label }], default: s(d.default[t.key] ?? false) })
    states = { key: "state", label: "状态", default: "default", values: [{ value: "default", label: "默认" }, ...inter.map((i) => ({ value: i.key, label: i.label, ...(INTERACTION[i.key] ? { interaction: INTERACTION[i.key] } : {}) }))] }
    whenOf = (w) => {
      const on = inter.filter((i) => w[i.key] === true)
      if (on.length > 1) return undefined
      return { ...Object.fromEntries(props.map((p) => [p.key, s(w[p.key] ?? false)])), state: on[0]?.key ?? "default" }
    }
  }
  // 预览画廊（见 galleryItems）：多格 → 一个「类型」维度；一格 → 只去外壳
  const gallery = d.renders?.length ? [] : galleryItems(d.html)
  const galleryKey = gallery.length > 1 ? (props.some((p) => p.key === "variant") ? "gallery" : "variant") : undefined
  if (galleryKey) {
    props.push({ key: galleryKey, label: "类型", values: gallery.map((g, i) => ({ value: `v${i + 1}`, label: g.cap || `类型 ${i + 1}` })), default: "v1" })
    exceptions.push({ component: en, kind: "拆开预览画廊", detail: `预览是 ${gallery.length} 格画廊（${gallery.map((g) => g.cap || "无标题").join("；")}），每格作为一种类型；画廊外壳和格标题不进片段` })
  } else if (gallery.length === 1) {
    exceptions.push({ component: en, kind: "去掉预览外壳", detail: `预览格标题「${gallery[0].cap || "无标题"}」只是预览说明，和 pv-item 外壳一起去掉，不进片段` })
  }
  const LABEL: Record<string, string> = { default: "默认", hover: "悬停", disabled: "禁用" }
  const missing = states.values.length > 1 ? ["default", "hover", "disabled"].filter((x) => !states.values.some((o) => o.value === x)) : []
  if (missing.length) waivers.push({ code: "PARADIGM_STATES", why: `源规范没有${missing.map((x) => LABEL[x]).join("、")}态，迁移不补造，待设计确认` })
  const axes = [...props.map((p) => p.key), states.key]
  const keyOf = (w: When) => axes.map((a) => `${a}=${w[a]}`).join("&")

  // combos (with the root class injected on the first element)
  const addRoot = (html: string) =>
    /^\s*<[a-zA-Z][\w-]*[^>]*\sclass="/.test(html)
      ? html.replace(/^(\s*<[a-zA-Z][\w-]*[^>]*?\sclass=")/, `$1${rootClass} `)
      : html.replace(/^(\s*<[a-zA-Z][\w-]*)/, `$1 class="${rootClass}"`)
  const raw = d.renders?.length
    ? d.renders.flatMap((x) => {
        const w0 = whenOf(x.when)
        const w = w0 && Object.fromEntries(axes.map((a) => [a, w0[a] ?? (a === states.key ? states.default : props.find((p) => p.key === a)!.default)]))
        if (!w) { exceptions.push({ component: en, kind: "组合未迁移", detail: `${JSON.stringify(x.when)}：同时打开两个交互状态，标准格式只有一个状态维度` }); return [] }
        return [{ when: w, html: x.html, v6: x.html }]
      })
    : gallery.length
      ? gallery.map((g, i) => ({ when: { ...Object.fromEntries(props.map((p) => [p.key, p.default])), ...(galleryKey ? { [galleryKey]: `v${i + 1}` } : {}), [states.key]: states.default }, html: g.html, v6: g.html }))
      : [{ when: { [states.key]: "default" }, html: `<div class="pv-gallery">${d.html}</div>`, v6: `<div class="pv-gallery">${d.html}</div>` }]
  const multiRoot = raw.some((x) => topLevelElements(x.html) !== 1)
  if (multiRoot) exceptions.push({ component: en, kind: "加外层", detail: "v6 预览有多个并列根元素，迁移时包一层 <div> 作为组件根" })
  // (d) classes no v6 rule defines have no effect: drop them
  const dropUndefined = (html: string) =>
    html.replace(/\sclass="([^"]*)"/g, (_m, v: string) => {
      const keep = v.split(/\s+/).filter((c) => !c || v6Classes.has(c) || (dropped.add(c), false))
      return ` class="${keep.join(" ")}"`
    })
  const dropped = new Set<string>()
  const combos: Combo[] = raw.map((x) => ({ when: x.when, toks: tokenize(addRoot(dropUndefined(multiRoot ? `<div>${x.html.trim()}</div>` : x.html.trim()))) }))
  if (dropped.size) exceptions.push({ component: en, kind: "去掉无效类", detail: `${[...dropped].join("、")}：v6 样式里没有定义，删去不影响显示` })

  // root inline style -> root rule when constant and not fought over by base rules on the root
  const mineCopies = new Set(copies.get(d.component) ?? [])
  const ownRules = join([...v6Rules.filter((r) => ownerOf(r) === d.component), ...mineCopies]
    .sort((a, b) => v6Rules.indexOf(a) - v6Rules.indexOf(b))
    .map((r) => (mineCopies.has(r) ? { ...r, selector: scopeCopy(r.selector, rootClass), joinable: -1 - v6Rules.indexOf(r) } : r))).map(toRule)
  const rootDecls: StyleRule["declarations"] = []
  const roots = combos.map((c) => c.toks[0] as Extract<Tok, { k: "open" }>)
  const rootStyles = roots.map((t) => t.attrs.find((a) => a[0] === "style")?.[1] ?? null)
  if (rootStyles[0] && rootStyles.every((x) => x === rootStyles[0])) {
    const rootClassesAll = [...new Set(roots.flatMap((t) => (t.attrs.find((a) => a[0] === "class")?.[1] ?? "").split(/\s+/)))]
    const fought = baseProps(rootClassesAll)
    const decls = tokenizeStyle(rootStyles[0]).split(";").map((x) => ({ prop: x.slice(0, x.indexOf(":")), value: x.slice(x.indexOf(":") + 1) }))
    if (!decls.some((x) => fought.has(x.prop) || ownRules.some((r) => r.declarations.some((y) => y.prop === x.prop)))) {
      rootDecls.push(...decls)
      for (const t of roots) t.attrs = t.attrs.filter((a) => a[0] !== "style")
    }
  }
  // tokenize remaining inline styles
  for (const c of combos) for (const t of c.toks) if (t.k === "open") t.attrs = t.attrs.map(([n, v]) => [n, n === "style" && v ? tokenizeStyle(v) : v])

  const { template, values } = infer(combos)
  const { data, axisData, overrides } = factor(combos, values, axes, states.key)
  const present = new Set(combos.map((c) => keyOf(c.when)))
  const all = axes.reduce<When[]>((acc, a) => acc.flatMap((w) => (a === states.key ? states.values : props.find((p) => p.key === a)!.values).map((v) => ({ ...w, [a]: v.value }))), [{}])
  const v6Why = (w: When) => d.exclude?.find((e) => Object.entries(e.when).every(([k, v]) => (k in w ? w[k] === s(v) : w[states.key] === (v === true ? k : w[states.key]))))?.why
  const exclude = all.filter((w) => !present.has(keyOf(w))).map((w) => ({ when: w, why: v6Why(w) ?? "v6 预览没有这个组合" }))

  const c: Component = {
    $schema: "octo-component/1",
    uid: `cp_${id.replace(/-/g, "_")}`,
    id, name: spec.title ?? en, enName, category: cat, status: "stable",
    props, states, template,
    ...(Object.keys(data).length ? { data } : {}),
    propData: Object.fromEntries(props.map((p) => [p.key, Object.fromEntries(p.values.map((v) => [v.value, axisData[p.key]?.[v.value] ?? {}]))])),
    stateData: Object.fromEntries(states.values.map((v) => [v.value, axisData[states.key]?.[v.value] ?? {}])),
    ...(overrides.size ? { overrides: [...overrides].map(([cb, x]) => ({ when: cb.when, data: x, why: "沿用 v6 预览：这个组合和按维度推出的值不同" })) } : {}),
    ...(exclude.length ? { exclude } : {}),
    ...(waivers.length ? { waivers } : {}),
    styles: { mode: "rules", rules: [{ selector: `.${rootClass}`, declarations: rootDecls }, ...ownRules] },
    docs: {
      summary: spec.summary ?? "",
      parts: (spec.parts ?? []).map(docText),
      use: (spec.rules?.use ?? []).map(docText),
      dont: (spec.rules?.dont ?? []).map(docText),
    },
    ...((mappings[d.component] ?? mappings[en])
      ? { design: { pixso: { ...(({ signature: _s, ...m }) => m)(mappings[d.component] ?? mappings[en]), ...(IDENTITY[id] ? { identityClass: IDENTITY[id] } : {}) } } }
      : {}),
    meta: { src: spec.src, migratedFrom: "v6", ...(d.note ? { v6Note: d.note } : {}) },
  }
  // 只改行内样式的悬停 / 按下改成状态类，生成的页面上才有真实交互（预览外观不变）
  const extracted = extractInlineStates(c as unknown as Component, [...baseRules, ...extraRules])
  for (const x of extracted.changed) exceptions.push({ component: en, kind: "交互状态改为状态类", detail: `「${x.label}」原来只改行内样式（${x.props.join("、")}），改为 ${x.selector} 上的状态类，页面上鼠标操作时真实生效；预览外观不变` })
  for (const x of extracted.skipped) exceptions.push({ component: en, kind: "交互行为", detail: `「${x.label}」${x.why}` })
  write(`components/${cat}/${id}/component.json`, extracted.component)
  migrated.push({ c: extracted.component, rootClass })
  categories.set(cat, [...(categories.get(cat) ?? []), id])
  comboMap[id] = raw.map((x) => ({ key: keyOf(x.when), when: x.when, v6: x.v6 }))
  perComponent[id] = { combos: combos.length, shapes: (template.match(/\{\{#shape\d+\}\}/g) ?? []).length || 1, overrides: overrides.size, exclude: exclude.length, ownRules: ownRules.length, rootStyleMoved: rootDecls.length > 0 }
  if (exclude.some((e) => e.why === "v6 预览没有这个组合")) exceptions.push({ component: en, kind: "组合排除", detail: `${exclude.length} 个组合 v6 没有预览，已列入 exclude` })
}

// index in v6 order
const v6Index = read(path.join(LEGACY, "data/components/index.json"))
const order: string[] = v6Index.groups ?? []
const itemOrder = (v6Index.items as string[]).map((p) => partsOf(p.replace(/\/spec\.json$/, "")).en)
const idOf = (en: string) => ID_OVERRIDE[en]?.id ?? kebab(en)
const index: IndexFile = {
  $schema: "octo-index/1",
  categories: [...categories].map(([cat, items]) => ({ id: cat, label: cat, order: order.indexOf(cat) + 1 || 99, items: items.sort((a, b) => itemOrder.map(idOf).indexOf(a) - itemOrder.map(idOf).indexOf(b)) })).sort((a, b) => a.order - b.order),
}
write("components/index.json", index)

// ------------------------------------------------------------------ patterns (v6 Agent-pack page skeletons)
type El = { tag: string; attrs: [string, string | null][]; children: Nd[] }
type Nd = El | { text: string } | { comment: string }
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"])
function tree(html: string): Nd[] {
  const root: El = { tag: "#root", attrs: [], children: [] }
  const stack = [root]
  for (const t of tokenize(html)) {
    const top = stack[stack.length - 1]
    if (t.k === "text") top.children.push({ text: t.text })
    else if (t.k === "comment") top.children.push({ comment: t.text })
    else if (t.k === "open") {
      const el: El = { tag: t.tag, attrs: t.attrs, children: [] }
      top.children.push(el)
      if (!t.self && !VOID.has(t.tag)) stack.push(el)
    } else {
      while (stack.length > 1 && stack.pop()!.tag !== t.tag);
    }
  }
  return root.children
}
const isEl = (n: Nd): n is El => "tag" in n
const cls = (el: El) => (el.attrs.find((a) => a[0] === "class")?.[1] ?? "").split(/\s+/).filter(Boolean)
const serialize = (n: Nd): string =>
  "comment" in n ? `<!--${n.comment}-->`
  : "text" in n ? escapeHtml(n.text)
  : `<${n.tag}${n.attrs.map(([k, v]) => (v === null ? ` ${k}` : ` ${k}="${escapeHtml(v)}"`)).join("")}>${VOID.has(n.tag) ? "" : `${n.children.map(serialize).join("")}</${n.tag}>`}`
/** strip the prefix from classes, tokenize inline styles, drop data-* (association attributes are added by the renderer) */
function clean(n: Nd): Nd {
  if (!isEl(n)) return n
  const attrs = n.attrs
    .filter(([k]) => !k.startsWith("data-"))
    .map(([k, v]): [string, string | null] => (k === "class" && v ? [k, unprefix(` ${v}`).trim().replace(/\s+/g, " ")] : k === "style" && v ? [k, tokenizeStyle(v)] : [k, v]))
  return { ...n, attrs, children: n.children.map(clean) }
}
const contains = (n: Nd, pred: (e: El) => boolean): boolean => isEl(n) && (pred(n) || n.children.some((c) => contains(c, pred)))
const patternIds: string[] = []
const patternsDir = path.join(LEGACY, "_agent/patterns")
// ---- recognising components inside a skeleton (any system) ----
// Each combination's own element = its root, minus preview frame wrappers (an element whose classes are only the root
// class and preview-only pv-* classes, around exactly one element). Its signature = the classes on that element the
// component owns (the first class of one of its own selectors). A skeleton element carrying a combination's whole
// signature is that component; the combination used is the one whose markup equals the element's, else the closest
// one by classes and text (recorded in the report).
const norm = (h: string) => h.replace(/>\s+</g, "><").replace(/\s+/g, " ").trim()
// structure only (a skeleton's texts are its own and say nothing about which combination it is): the class list of every element
const words = (h: string) => [...h.matchAll(/\sclass="([^"]*)"/g)].map((m) => m[1].split(/\s+/).filter(Boolean)).filter((x) => x.length)
// how far a combination is from the skeleton element: every skeleton element looks for the combination's elements with the
// same main (first) class and counts the modifier classes that differ (a missing element counts 1); elements only the
// combination has cost nothing — a preview usually shows more content than a skeleton
const distance = (sk: string[][], combo: string[][]) =>
  sk.reduce((sum, e) => {
    const same = combo.filter((c) => c[0] === e[0])
    if (!same.length) return sum + 1
    return sum + Math.min(...same.map((c) => { const u = new Set([...e, ...c]); return [...u].filter((k) => !e.includes(k) || !c.includes(k)).length / u.size }))
  }, 0)
const signatures = migrated.flatMap(({ c, rootClass }) => {
  if (c.styles.mode === "vendored") return []
  const owned = new Set(c.styles.rules.flatMap((r) => splitList(r.selector).map((part) => /^\.([A-Za-z_][\w-]*)/.exec(part)?.[1])).filter((x): x is string => !!x && x !== rootClass && !x.startsWith("pv-")))
  let rendered: { when: When; html: string }[]
  try { rendered = renderCombos(c, { attrs: false }) } catch { return [] }
  return rendered.flatMap((x) => {
    let el = tree(x.html).find(isEl)
    const frameOnly = (e: El) => cls(e).every((k) => k === rootClass || k.startsWith("pv-"))
    while (el && frameOnly(el) && el.children.filter(isEl).length === 1 && !el.children.some((n) => "text" in n && n.text.trim())) el = el.children.find(isEl)
    if (!el) return []
    const sig = cls(el).filter((k) => owned.has(k))
    if (!sig.length) return []
    const core: El = { ...el, attrs: el.attrs.map(([k, v]) => [k, k === "class" && v ? v.split(/\s+/).filter((z) => z !== rootClass).join(" ") : v] as [string, string | null]) }
    const html = serialize(core)
    const label = Object.entries(x.when).map(([k, v]) => { const ax = k === c.states.key ? c.states.values : c.props.find((p) => p.key === k)?.values; return ax?.find((o) => o.value === v)?.label ?? v }).join(" · ")
    const st = c.states.values.find((v) => v.value === x.when[c.states.key])
    const isDefault = c.props.every((p) => x.when[p.key] === p.default) && x.when[c.states.key] === c.states.default
    return [{ c, when: x.when, label, sig, norm: norm(html), words: words(html), interactive: !!st?.interaction, isDefault }]
  })
})
// lexicographic: the first differing entry decides
const better = (a: number[], b: number[]) => { const k = a.findIndex((v, i) => v !== b[i]); return k >= 0 && a[k] > b[k] }
const instanceCache = new Map<El, { c: Component; when: When; label: string; exact: boolean } | undefined>()
const instanceOf = (e: El) => {
  if (instanceCache.has(e)) return instanceCache.get(e)
  const mine = new Set(cls(e))
  const cands = signatures.filter((s) => s.sig.every((k) => mine.has(k)))
  // a skeleton is a still page: exact markup first, then no hover / pressed / focus look, then the closest structure,
  // then the component's default combination
  let best: { c: Component; when: When; label: string; exact: boolean; key: number[] } | undefined
  if (cands.length) {
    const html = serialize(e), n0 = norm(html), w0 = words(html)
    for (const s of cands) {
      const exact = s.norm === n0
      const key = [exact ? 1 : 0, s.interactive ? 0 : 1, -distance(w0, s.words), s.isDefault ? 1 : 0, s.sig.length]
      if (!best || better(key, best.key)) best = { c: s.c, when: s.when, label: s.label, exact, key }
    }
  }
  const r = best && { c: best.c, when: best.when, label: best.label, exact: best.exact }
  instanceCache.set(e, r)
  return r
}
const componentNodes: { at: string; component: string; combo: string; exact: boolean }[] = []
// 网站上的 Pattern（v6 data/patterns）和骨架对应：导入包只收骨架，网站上有、没有骨架的 Pattern 会丢，要写进导入报告。
// 骨架 README 写「来源 Pattern：<名字>」（可多个，用、隔开；名字可以是英文名、标题或简称）；没写时按名字互相包含对应。
const siteIndexFile = path.join(LEGACY, "data/patterns/index.json")
const siteIndex: { groups?: string[]; items?: string[]; shortNames?: Record<string, string> } = existsSync(siteIndexFile) ? read(siteIndexFile) : {}
const sitePatterns = (siteIndex.items ?? []).flatMap((it) => {
  const f = path.join(LEGACY, "data/patterns", it)
  if (!existsSync(f)) return []
  const spec = read(f) as { name?: string; title?: string; group?: string | null }
  const parts = it.split("/")
  const name = spec.name ?? parts[parts.length - 2]
  const title = (spec.title ?? name).trim()
  const group = (siteIndex.groups ?? []).length && parts.length > 2 ? parts[0] : null
  return [{ name, title, short: siteIndex.shortNames?.[name] ?? title.split(/[：:]/)[0].trim(), group, keys: [name, title, siteIndex.shortNames?.[name], title.split(/[：:]/)[0].trim()].filter((x): x is string => !!x) }]
})
const linkedSite = new Set<string>()
const siteOf = (readme: string, display: string) => {
  const declared = /^来源 ?Pattern[：:]\s*(.+)$/m.exec(readme)?.[1].split(/[、,，]/).map((x) => x.trim()).filter(Boolean)
  if (declared) {
    const hit = declared.map((d) => [d, sitePatterns.find((sp) => sp.keys.includes(d))] as const)
    const unknown = hit.filter(([, sp]) => !sp).map(([d]) => d)
    return { found: hit.flatMap(([, sp]) => (sp ? [sp] : [])), unknown }
  }
  return { found: sitePatterns.filter((sp) => [sp.short, sp.title.split(/[：:]/)[0].trim()].some((k) => k && (display.includes(k) || k.includes(display)))), unknown: [] as string[] }
}
const categoryOrder = [...(siteIndex.groups ?? []), "页面"]
const patternCats = new Map<string, string>()
for (const pid of existsSync(patternsDir) ? readdirSync(patternsDir).filter((x) => existsSync(path.join(patternsDir, x, "template.html"))).sort() : []) {
  const html = readFileSync(path.join(patternsDir, pid, "template.html"), "utf8")
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1]
  for (const m of body.matchAll(/class="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (c) patternClasses.add(unprefix(c))
  const isMain = (e: El) => cls(e)[0] === "main"
  const used = new Set<string>()
  const regionName = (e: El) => {
    let n = (cls(e)[0] ?? e.tag).replace(/[^a-z0-9-]/g, "") || "region"
    while (used.has(n)) n += "-2"
    used.add(n)
    return n
  }
  const lost: string[] = []
  componentNodes.length = 0
  const toRegion = (n: El): PatternNode => {
    const extra = n.attrs.filter(([k]) => k !== "class").map(([k]) => k)
    if (extra.length) lost.push(`${n.tag}.${cls(n).join(".")}: ${extra.join(",")}`)
    return { region: regionName(n), tag: n.tag, ...(cls(n).length ? { class: cls(n).join(" ") } : {}), children: n.children.map(toNode).filter((x): x is NonNullable<typeof x> => !!x) }
  }
  const toNode = (n: Nd): PatternNode | undefined => {
    if ("text" in n) return n.text.trim() ? { html: escapeHtml(n.text.trim()) } : undefined
    if ("comment" in n) return { html: `<!--${n.comment}-->` }
    if (contains(n, isMain)) return toRegion(n)
    // an element that is a component (carries its root's own classes) becomes a component node: the skeleton then uses
    // the real component, and the page and Pixso get it as that component
    const hit = instanceOf(n)
    if (hit) {
      componentNodes.push({ at: `${n.tag}.${cls(n).join(".")}`, component: hit.c.name, combo: hit.label, exact: hit.exact })
      const st = hit.c.states.key
      const props = Object.fromEntries(Object.entries(hit.when).filter(([k]) => k !== st))
      return { component: hit.c.id, ...(Object.keys(props).length ? { props } : {}), ...(hit.when[st] !== hit.c.states.default ? { state: hit.when[st] } : {}) }
    }
    // a container holding components: a region, so its components can be component nodes
    if (n.children.some((c) => contains(c, (e) => !!instanceOf(e)))) return toRegion(n)
    return { html: serialize(n) }
  }
  const tops = tree(body).map(clean).filter((n) => !("text" in n && !n.text.trim()))
  if (tops.length !== 1 || !isEl(tops[0])) throw new Error(`${pid}: 骨架 body 里应恰好一个根元素`)
  // 没有内容区（第一个类为 main 的元素）的骨架是一段局部样例（如组件级 Pattern）：根元素作为区域，整段就是内容区
  const hasMain = contains(tops[0], isMain)
  const layout = hasMain ? toNode(tops[0])! : toRegion(tops[0])
  const contentArea = hasMain ? "main" : (layout as { region: string }).region
  const readme = readFileSync(path.join(patternsDir, pid, "README.md"), "utf8")
  const display = (/^# (.+)$/m.exec(readme)?.[1] ?? pid).replace(/\s*\*（推断）\*\s*/, "").replace(/骨架$/, "").trim()
  const site = siteOf(readme, display)
  for (const sp of site.found) linkedSite.add(sp.name)
  if (site.unknown.length) exceptions.push({ component: `骨架 ${pid}`, kind: "来源 Pattern 不存在", detail: `README 写的来源 Pattern「${site.unknown.join("、")}」不在网站的 Pattern 里` })
  const groups = [...new Set(site.found.map((sp) => sp.group).filter((g): g is string => !!g))]
  const category = groups.length === 1 ? groups[0] : "页面"
  patternCats.set(pid, category)
  const sectionItems = (title: RegExp) => {
    const m = new RegExp(`^## ${title.source}[^\\n]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, "m").exec(readme)
    return m ? [...m[1].matchAll(/^(?:\d+\.|-)\s+(.+)$/gm)].map((x) => x[1].trim()) : []
  }
  const summary = /^适用：(.+)$/m.exec(readme)?.[1].trim() ?? ""
  const pattern = {
    $schema: "octo-pattern/1",
    uid: `pt_${createHash("sha1").update(pid).digest("hex").slice(0, 8)}`,
    id: pid,
    name: display,
    category,
    status: "stable",
    layout,
    contentArea,
    docs: { summary, useWhen: summary ? [summary] : [], structure: sectionItems(/结构/), rules: sectionItems(/规则/) },
    preview: { width: 1440 },
    meta: { migratedFrom: "v6 Agent 包骨架", ...(lost.length ? { droppedRegionAttributes: lost } : {}), ...(componentNodes.length ? { componentNodes: [...componentNodes] } : {}) },
  }
  const approx = componentNodes.filter((x) => !x.exact)
  if (componentNodes.length) exceptions.push({ component: `骨架 ${pid}`, kind: "改为组件节点", detail: `${componentNodes.length} 处组件写法改为引用组件（${[...new Set(componentNodes.map((x) => x.component))].join("、")}）${approx.length ? `；其中 ${approx.length} 处骨架里的写法和组件预览不完全一样，用了最接近的组合，显示的是组件预览里的内容：${approx.map((x) => `${x.at} → ${x.component}「${x.combo}」`).join("；")}` : ""}` })
  write(`patterns/${category}/${pid}/pattern.json`, pattern)
  patternIds.push(pid)
}
const pOrder = ["list-page", "form-page"]
if (patternIds.length) {
  const cats = categoryOrder.filter((c, i) => categoryOrder.indexOf(c) === i && patternIds.some((id) => patternCats.get(id) === c))
  write("patterns/index.json", { $schema: "octo-index/1", categories: cats.map((c, i) => ({ id: c, label: c, order: i + 1, items: patternIds.filter((id) => patternCats.get(id) === c).sort((a, b) => (pOrder.indexOf(a) + 99) % 100 - (pOrder.indexOf(b) + 99) % 100) })) })
}
report.patterns = patternIds
const siteMissing = sitePatterns.filter((sp) => !linkedSite.has(sp.name))
report.sitePatternsWithoutSkeleton = siteMissing.map((sp) => sp.name)
if (siteMissing.length) exceptions.push({ component: "Pattern", kind: "Pattern 没有骨架", detail: `网站上 ${sitePatterns.length} 个 Pattern，其中 ${siteMissing.length} 个没有对应的页面骨架，导入包里没有它们：${siteMissing.map((sp) => `${sp.title}（${sp.name}）`).join("、")}。在 _agent/patterns/ 里按源规范样例补骨架，README 写「来源 Pattern：<名字>」` })

// tokens last: every step above may add tokens
tokensDoc.groups = tokensDoc.groups.filter((g) => Object.values(tokens).some((t: Token) => t.group === g.id))
write("tokens.json", tokensDoc)

if (protoReport.tokens?.derived?.length) exceptions.push({ component: "Token", kind: "补全 Token", detail: `源规范给了值但没给 Token 名，迁移时生成：${protoReport.tokens.derived.join("、")}` })
if (protoReport.tokens?.unmapped?.length) exceptions.push({ component: "Token", kind: "未迁移", detail: `${protoReport.tokens.unmapped.join("、")}：标准格式里放不进去，没有迁移` })
for (const [owner, rs] of copies) exceptions.push({ component: partsOf(owner).en, kind: "复制公共规则", detail: `${rs.map((r) => r.selector).join("、")}：源样式里排在本组件规则后面、会覆盖它；挪进基础样式后顺序变了，在组件样式里按原顺序复制一份，保持原来的覆盖关系` })
if (raised.length) exceptions.push({ component: "基础样式", kind: "提高权重", detail: `${raised.join("、")}：挪进基础样式后排在组件样式前面，重复一个自身类名提高权重，保持原来的覆盖关系` })
if (previewOnlyDropped) exceptions.push({ component: "基础样式", kind: "去掉预览专用规则", detail: `${previewOnlyDropped} 条选择器依赖预览专用属性 data-pv-*（预览格定格悬停 / 聚焦 / 按下用），页面上不会生效；原来的 :hover 等规则保留` })
if (atRulesDropped.length) exceptions.push({ component: "基础样式", kind: "未迁移", detail: `${atRulesDropped.join("、")}：标准格式暂不支持，未迁移` })
if (!(v6Index.groups ?? []).length && categories.has(DEFAULT_CATEGORY)) exceptions.push({ component: "全部", kind: "统一分类", detail: `源规范没有组件分类，组件归入「${DEFAULT_CATEGORY}」` })
// 片段完全没用基础样式里的同名类、页面骨架却在用：预览另画了一套结构（如用 div 栅格画表格），拼进页面就是两种写法。只报告，不替它改
for (const o of baseClassOwners)
  if (!o.usesBase && patternClasses.has(o.id))
    exceptions.push({ component: o.en, kind: "片段和骨架不是同一套写法", detail: `基础样式里有 .${o.id} 的规则，页面骨架也在用，但 ${o.en} 的预览片段一处都没用；转化时应把这个组件的预览改成用 .${o.id} 这套结构（和骨架一致），不另画一套` })
Object.assign(report, { components: v6s.length, baseRules: baseRules.length, ...(scrollLocks.length ? { scrollLocksDropped: scrollLocks } : {}), keyframes: keyframes.map((k) => k.name), literalsKept, tokensAdded: [], perComponent, exceptions })
write("../migrate-report.json", report)
write("../v6-baseline.json", comboMap)
return report
}
