// Migrate the minimal-validation prototype source (+ v6 work dir) into the standard formats (spec §14).
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, statSync } from "node:fs"
import path from "node:path"
import { createHash } from "node:crypto"
import type { Component, IndexFile, System, Token, Tokens } from "../core/types.ts"

/** Prototype source (+ v6 work dir) -> standard system / tokens / guides / components (spec §14). Returns a report. */
/** Source spec name from the v6 trace: _trace/manifest.json name + source file. */
const specNameOf = (LEGACY: string) => {
  try {
    const m = JSON.parse(readFileSync(path.join(LEGACY, "_trace/manifest.json"), "utf8")) as { name?: string; source?: string }
    return m.name ? `${m.name}${m.source ? `（${m.source}）` : ""}` : "未登记的源规范"
  } catch {
    return "未登记的源规范"
  }
}


// ---------------------------------------------------------------- 转化 Skill 输出里没有 Token 名的条目
/**
 * 标准格式里一切都是 Token；转化 Skill 的 token.json 里有些值没有 Token 名（源规范没给），以前迁移时会被静默丢掉。
 * 这里按种类处理，迁移的两条路径（有原型目录 / 只有 Skill 输出）都先过这一步：
 *  - 字号条目上的行高、字重：生成配套 Token（font-line-height-x、<字号>-font-weight），写回 refs，和字号同组
 *  - 没有 Token 名的字体家族：生成 font-family-<名字>
 *  - 用法条目（kind = usage，ref 指向某个 Token）：记成那个 Token 的「常用」场景，写进它的说明
 *  - 其余放不进去的：列在 unmapped，由迁移报告列出，不再无声丢失
 */
type V6Entry = { name?: string; token?: string | null; ref?: string | null; kind?: string; fontSize?: string; lineHeight?: string | number | null; fontWeight?: string | number | null; refs?: Record<string, string | null> }
type V6Family = { name?: string; token?: string | null; stack?: string }
export type V6TokenNotes = { derived: { name: string; group: string; from: string }[]; usage: Map<string, string[]>; unmapped: string[] }
const FAMILIES = ["color", "spacing", "radius", "typography", "shadow", "other"]
export function normalizeV6Tokens(v6: Record<string, { groups?: { id: string; label?: string; tokens?: V6Entry[] }[]; families?: V6Family[] }>): V6TokenNotes {
  const strip = (x: string) => x.replace(/^--/, "")
  const taken = new Set<string>()
  for (const fam of FAMILIES) {
    for (const g of v6[fam]?.groups ?? []) for (const t of g.tokens ?? []) {
      if (t.token) taken.add(strip(t.token))
      for (const r of Object.values(t.refs ?? {})) if (typeof r === "string") taken.add(strip(r))
    }
    for (const f of v6[fam]?.families ?? []) if (f.token) taken.add(strip(f.token))
  }
  const free = (base: string) => { let n = base, i = 2; while (taken.has(n)) n = `${base}-${i++}`; taken.add(n); return n }
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "base"
  const notes: V6TokenNotes = { derived: [], usage: new Map(), unmapped: [] }
  for (const fam of FAMILIES) {
    const groups = v6[fam]?.groups ?? []
    groups.forEach((g, gi) => {
      const gid = /^[a-z0-9][a-z0-9-]*$/.test(g.id) ? `${fam}-${g.id}` : `${fam}-${gi + 1}`
      for (const t of g.tokens ?? []) {
        if (t.token) {
          if (t.fontSize === undefined) continue
          const sfx = strip(t.token).replace(/^(font-size|text|font|fs)-/, "")
          t.refs ??= { fontSize: t.token }
          t.refs.fontSize ??= t.token
          if (t.lineHeight != null && t.lineHeight !== "" && !t.refs.lineHeight) { t.refs.lineHeight = free(`font-line-height-${sfx}`); notes.derived.push({ name: t.refs.lineHeight, group: gid, from: `${strip(t.token)} 的行高 ${t.lineHeight}` }) }
          if (t.fontWeight != null && t.fontWeight !== "" && !t.refs.fontWeight) { t.refs.fontWeight = free(`${strip(t.token)}-font-weight`); notes.derived.push({ name: t.refs.fontWeight, group: gid, from: `${strip(t.token)} 的字重 ${t.fontWeight}` }) }
          continue
        }
        if (t.ref && (t.kind === "usage" || t.name)) {
          const r = strip(t.ref)
          notes.usage.set(r, [...(notes.usage.get(r) ?? []), t.name ?? ""].filter(Boolean))
          continue
        }
        notes.unmapped.push(`${g.label ?? g.id}：${t.name ?? "（无名）"}`)
      }
    })
    const famGroup = (() => { const i = groups.findIndex((g) => (g as { kind?: string }).kind === "styles"); const g = groups[Math.max(0, i)]; return g ? (/^[a-z0-9][a-z0-9-]*$/.test(g.id) ? `${fam}-${g.id}` : `${fam}-${Math.max(0, i) + 1}`) : `${fam}-styles` })()
    for (const f of v6[fam]?.families ?? []) {
      if (f.token || !f.stack) continue
      f.token = free(`font-family-${slug(f.name ?? f.stack.split(",")[0])}`)
      notes.derived.push({ name: f.token, group: famGroup, from: `字体家族 ${f.name ?? f.stack}` })
    }
  }
  return notes
}

export function migratePrototype(PROTO: string, LEGACY: string, OUT: string, opts: { specName?: string } = {}) {
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"))
const write = (rel: string, data: unknown) => {
  const p = path.join(OUT, rel)
  mkdirSync(path.dirname(p), { recursive: true })
  writeFileSync(p, typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n")
}
const uid = (prefix: string, s: string) => `${prefix}_${createHash("sha1").update(s).digest("hex").slice(0, 8)}`

if (existsSync(OUT)) rmSync(OUT, { recursive: true })
const report: Record<string, unknown> = {}

// ---------------------------------------------------------------- system
const protoSystem = read(path.join(PROTO, "system.json"))
const agent = read(path.join(LEGACY, "_trace/agent.json"))
const list = (v: unknown) => (Array.isArray(v) ? v : String(v ?? "").split("、").filter(Boolean))
const system: System = {
  $schema: "octo-design-system/1",
  id: protoSystem.id,
  name: protoSystem.name,
  prefix: protoSystem.prefix,
  domain: agent.domain,
  texts: {
    summary: protoSystem.texts?.summary ?? agent.summary,
    ...(protoSystem.texts?.intro ? { intro: protoSystem.texts.intro } : agent.intro ? { intro: agent.intro } : {}),
    ...(agent.skillDescription ? { skillDescription: agent.skillDescription } : {}),
    askExamples: list(agent.askExamples),
    makeExamples: list(agent.makeExamples),
    specialExamples: list(agent.specialExamples),
  },
  themes: ["light"],
  styleMode: agent.styleMode === "tailwind" || /tailwindcss/i.test(existsSync(path.join(LEGACY, "data/preview.css")) ? readFileSync(path.join(LEGACY, "data/preview.css"), "utf8").slice(0, 400) : "") ? "vendored" : "rules",
  domainRules: [],
  workflows: [],
  provenance: { importedFrom: opts.specName ?? specNameOf(LEGACY), importer: "octo-ds-kit migrate fromPrototype", at: new Date().toISOString().slice(0, 10) },
}
write("system.json", system)

// ---------------------------------------------------------------- tokens
const v6 = read(path.join(LEGACY, "data/token.json"))
const v6Notes = normalizeV6Tokens(v6)
const CATEGORY: Record<string, string> = { color: "color", spacing: "spacing", radius: "radius", typography: "typography", shadow: "shadow" }
const groups: Tokens["groups"] = []
const where = new Map<string, { group: string; family: string; kind?: string; desc?: string; src?: unknown }>()
let order = 0
for (const fam of ["color", "spacing", "radius", "typography", "shadow", "other"]) {
  ;(v6[fam]?.groups ?? []).forEach((g: { id: string; label: string; heading?: string; kind?: string; tokens: { token?: string; desc?: string; src?: unknown }[] }, i: number) => {
    const id = /^[a-z0-9][a-z0-9-]*$/.test(g.id) ? `${fam}-${g.id}` : `${fam}-${i + 1}`
    const category = CATEGORY[fam] ?? (g.id.startsWith("border") ? "border" : "other")
    groups.push({ id, label: g.label, category, ...(g.heading ? { heading: g.heading } : {}), order: ++order })
    for (const t of g.tokens) if (t.token) t.token = t.token.replace(/^--/, "")
    for (const t of g.tokens) if (t.token && !where.has(t.token)) where.set(t.token, { group: id, family: fam, kind: g.kind, desc: t.desc, src: t.src })
  })
}
for (const d of v6Notes.derived) if (!where.has(d.name)) where.set(d.name, { group: d.group, family: "typography", desc: `源规范：${d.from}` })
groups.push({ id: "other-ungrouped", label: "其他", category: "other", order: ++order })

const typeOf = (name: string, value: string, family?: string): Token["$type"] => {
  if (/^font-family/.test(name)) return "fontFamily"
  if (/^font-weight/.test(name)) return "fontWeight"
  if (family === "shadow" || /^shadow/.test(name)) return "shadow"
  if (family === "color" || /^#|^rgba?\(|^hsla?\(/.test(value)) return "color"
  if (/^-?[\d.]+(px|rem|em|%)$/.test(value) || /^calc\(/.test(value)) return "dimension"
  if (/^-?[\d.]+$/.test(value)) return "number"
  return "other"
}
const proto = read(path.join(PROTO, "tokens.json")).tokens as Record<string, { $value: string; addedAtImport?: boolean; linkedAtImport?: boolean }>
const tokens: Record<string, Token> = {}
const ungrouped: string[] = []
const madeUp = new Map<string, string>()
for (const [name, t] of Object.entries(proto)) {
  // tokens an older importer made up from literals (addedAtImport) are not part of the spec: the literals stay literals
  if (t.addedAtImport) { madeUp.set(name, t.$value); continue }
  const w = where.get(name)
  const literal = t.$value.startsWith("{") ? proto[t.$value.slice(1, -1)]?.$value ?? "" : t.$value
  const group =
    w?.group ??
    (/^font-(family|line-height)/.test(name) ? "typography-styles"
    : (ungrouped.push(name), "other-ungrouped"))
  tokens[name] = {
    uid: uid("tk", name),
    $type: typeOf(name, literal, w?.family),
    $value: t.$value,
    group,
    tier: w?.kind === "palette" ? "primitive" : "semantic",
    ...(w?.desc ? { description: w.desc } : {}),
    ...(w?.src || t.linkedAtImport
      ? { meta: { ...(w?.src ? { src: w.src } : {}), ...(t.linkedAtImport ? { linkedAtImport: true } : {}) } }
      : {}),
  }
}
// usage examples ("按钮之间 → space-size-16") go into the referenced token's description: the site and the Agent's token table show it
const usageLost: string[] = []
for (const [ref, names] of v6Notes.usage) {
  const t = tokens[ref]
  if (!t) { usageLost.push(...names.map((n) => `${n} → ${ref}`)); continue }
  const used = `常用：${names.join("、")}`
  t.description = t.description ? `${t.description}；${used}` : used
}
// a reference must point at the same $type; references to a different type mean the type guess was wrong
for (const t of Object.values(tokens)) {
  const r = typeof t.$value === "string" && /^\{(.+)\}$/.exec(t.$value)?.[1]
  if (r && tokens[r]) t.$type = tokens[r].$type
}
write("tokens.json", { $schema: "octo-tokens/2", groups: groups.filter((g) => Object.values(tokens).some((t) => t.group === g.id)), tokens } satisfies Tokens)
report.tokens = { total: Object.keys(tokens).length, groups: groups.length, ungrouped, derived: v6Notes.derived.map((d) => `${d.name}（${d.from}）`), unmapped: [...v6Notes.unmapped, ...usageLost.map((x) => `用法条目指向不存在的 Token：${x}`)] }

// ---------------------------------------------------------------- base styles and guides
// Base styles are copied as the spec wrote them (decision 2026-12-03: no made-up size tokens such as a 16px icon size).
const base = read(path.join(PROTO, "styles/base.json")) as { rules: { selector: string; declarations: { prop: string; value: string }[] }[] }
// a prototype from an older importer may still reference its made-up tokens: put the literal back
for (const r of base.rules) for (const d of r.declarations)
  d.value = d.value.replace(/var\(\s*--([\w-]+)\s*\)/g, (m, n: string) => madeUp.get(n) ?? m)
write("styles/base.json", { $schema: "octo-styles/1", rules: base.rules })
write("tokens.json", { $schema: "octo-tokens/2", groups: groups.filter((g) => Object.values(tokens).some((t) => t.group === g.id)), tokens } satisfies Tokens)

// Text in guides: literal colours that equal a semantic token become {token} references (same rule as step 3).
const valueOf = (n: string, seen: string[] = []): string | undefined => {
  const v = tokens[n]?.$value
  if (typeof v !== "string" || seen.includes(n)) return undefined
  const r = /^\{(.+)\}$/.exec(v)?.[1]
  return r ? valueOf(r, [...seen, n]) : v
}
const semanticByHex = new Map<string, string[]>()
for (const n of Object.keys(tokens)) {
  const v = valueOf(n)
  if (tokens[n].tier === "semantic" && v && /^#[0-9a-f]{6}$/i.test(v)) semanticByHex.set(v.toLowerCase(), [...(semanticByHex.get(v.toLowerCase()) ?? []), n])
}
let textRefs = 0
const withRefs = (text: string) =>
  text
    .replace(/`([a-z][a-z0-9-]*)`(\s*[（(]?\s*)(#[0-9A-Fa-f]{6})\b/g, (m, name, gap, hex) =>
      valueOf(name)?.toLowerCase() === hex.toLowerCase() ? (textRefs++, `\`${name}\`${gap}{${name}}`) : m)
    .replace(/(?<![{\w])#[0-9A-Fa-f]{6}\b/g, (hex) => {
      const hits = semanticByHex.get(hex.toLowerCase()) ?? []
      const pick = hits.includes("color-brand") ? "color-brand" : hits.length === 1 ? hits[0] : undefined
      return pick ? (textRefs++, `{${pick}}`) : hex
    })
const docs: { id: string; file: string; title: string; targets: string[] }[] = []
if (existsSync(path.join(LEGACY, "data/design.md"))) {
  write("guides/design.md", withRefs(readFileSync(path.join(LEGACY, "data/design.md"), "utf8")))
  docs.push({ id: "design", file: "design.md", title: "设计原则", targets: ["site.overview"] })
}
if (existsSync(path.join(PROTO, "guides/README.md"))) {
  write("guides/README.md", withRefs(readFileSync(path.join(PROTO, "guides/README.md"), "utf8")))
  docs.push({ id: "agent-readme", file: "README.md", title: "设计手册", targets: ["agent.readme"] })
}

write("guides/index.json", { $schema: "octo-guides/1", docs })

// ---------------------------------------------------------------- components
const INTERACTION: Record<string, "hover" | "active" | "focus"> = { hover: "hover", pressed: "active", focus: "focus" }
const categories = new Map<string, string[]>()
const compRoot = path.join(PROTO, "components")
for (const cat of readdirSync(compRoot).filter((c) => statSync(path.join(compRoot, c)).isDirectory())) {
  for (const id of readdirSync(path.join(compRoot, cat))) {
    const p = path.join(compRoot, cat, id, "component.json")
    if (!existsSync(p)) continue
    const c = read(p)
    const [pk, prop] = Object.entries(c.props as Record<string, { label: string; values: { value: string; label: string }[]; default: string }>)[0]
    const stateData = Object.fromEntries(Object.entries(c.stateData as Record<string, Record<string, unknown>>).map(([k, v]) => {
      const { selectTarget: _drop, ...rest } = v
      return [k, rest]
    }))
    const selectOn = Object.entries(c.stateData as Record<string, Record<string, unknown>>).filter(([, v]) => v.selectTarget).map(([k]) => k)
    const out: Component = {
      $schema: "octo-component/1",
      uid: `cp_${id.replace(/-/g, "_")}`,
      id,
      name: c.name,
      enName: c.enName,
      category: cat,
      status: "stable",
      props: [{ key: pk, label: prop.label, values: prop.values, default: prop.default }],
      states: {
        key: c.states.key, label: c.states.label, default: c.states.default,
        values: c.states.values.map((s: { value: string; label: string }) => ({ ...s, ...(INTERACTION[s.value] ? { interaction: INTERACTION[s.value] } : {}) })),
      },
      template: c.template,
      ...(c.data && Object.keys(c.data).length ? { data: c.data } : {}),
      propData: { [pk]: c.variantData },
      stateData,
      ...(Object.keys(c.overrides ?? {}).length
        ? {
            overrides: Object.entries(c.overrides as Record<string, Record<string, unknown>>).map(([key, data]) => {
              const { _why, ...rest } = data
              return { when: Object.fromEntries(key.split("&").map((kv) => kv.split("="))), data: rest, why: String(_why ?? "源规范预览的特例") }
            }),
          }
        : {}),
      ...(c.collection
        ? { collection: { name: c.collection.name, items: c.collection.texts.map((text: string) => ({ text })), selectedIndex: c.collection.selectedIndex, stateTarget: c.collection.stateTarget, ...(selectOn.length ? { selectOn } : {}) } }
        : {}),
      styles: { mode: c.styles.mode === "vendored" ? "vendored" : "rules", rules: c.styles.rules },
      docs: { summary: c.docs.summary, parts: c.docs.parts ?? [], use: c.docs.use ?? [], dont: c.docs.dont ?? [] },
      ...(c.design?.pixso ? { design: { pixso: c.design.pixso } } : {}),
      meta: { src: c.meta?.src, migratedFrom: "prototype" },
    }
    write(`components/${cat}/${id}/component.json`, out)
    categories.set(cat, [...(categories.get(cat) ?? []), id])
  }
}
const v6Index = existsSync(path.join(LEGACY, "data/components/index.json")) ? read(path.join(LEGACY, "data/components/index.json")) : null
const v6Order: string[] = (v6Index?.groups ?? v6Index?.categories ?? []).map((g: { label?: string; id?: string; name?: string }) => g.label ?? g.id ?? g.name)
const index: IndexFile = {
  $schema: "octo-index/1",
  categories: [...categories].map(([id, items]) => ({ id, label: id, order: v6Order.includes(id) ? v6Order.indexOf(id) + 1 : 99, items: items.sort() })).sort((a, b) => a.order - b.order),
}
write("components/index.json", index)
report.components = [...categories]
report.textRefs = textRefs
return report
}
