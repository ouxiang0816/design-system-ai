// W14: v6 work dirs whose previews were captured from the source library's Storybook and whose styles are the library's
// compiled Tailwind (v6 "tailwind" mode, e.g. the energy design system).
//
// Decisions (recorded in the tech spec):
//  - The compiled stylesheet (data/preview.css) is kept as is: source assets/<cssFile>, system.assets.vendoredCss,
//    components styles.mode "vendored" with no rules of their own. Classes are never prefixed (pages have no Tailwind build).
//  - Each combination's markup is the content of `.pv-host` in data/components/<cat>/<Name>/combos/NNN.html, minus the
//    preview-only `pv-*` classes and `data-pv-*` attributes. A combination with several top-level nodes is wrapped in
//    `<div style="display:contents">` (one root, same layout).
//  - Templates are inferred from those renders with the W12 merger (one structure, variables, optional parts); values are
//    factored into propData / stateData / overrides the same way. Combinations the preview omitted become `exclude`.
//  - Values become slugs (`checked+disabled` -> `checked-disabled`, `editableCard` -> `editable-card`, booleans -> true/false);
//    labels keep the source wording.
//  - The source library renders geometry as inline styles and uses marker classes (`group`) without CSS: these paradigm
//    findings are recorded as component waivers with the reason, not rewritten. Anything else stays an error.
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Component, IndexFile, Pattern, When } from "../core/types.ts"
import { loadSource } from "../core/io.ts"
import { contextOf, validateComponent } from "../core/validate.ts"
import { canonical, factor, inferTemplate, isEl, parseHtml, serializeHtml, type El, type Nd } from "./unify.ts"
import { renderCombo } from "../core/render.ts"

type Opt = { value: string | boolean | number; label: string }
type Preview = {
  keys: string[]
  default: Record<string, string | boolean | number>
  variants?: { key: string; label: string; options: Opt[] }[]
  states?: { mode: "single"; key: string; label: string; options: Opt[] } | { mode: string } | null
  combos: Record<string, string>
  omitted?: Record<string, { why: string }>
  note?: string | null
}
type Spec = { name: string; title: string; group: string; summary?: { t?: string } | string; use?: ({ t?: string } | string)[]; dont?: ({ t?: string } | string)[] }

/** True when the work dir's previews came from Storybook and its styles are compiled Tailwind. */
export function isStorybookWorkDir(LEGACY: string) {
  const css = path.join(LEGACY, "data/preview.css")
  if (!existsSync(css)) return false
  const head = readFileSync(css, "utf8").slice(0, 400)
  const agent = existsSync(path.join(LEGACY, "_trace/agent.json")) ? JSON.parse(readFileSync(path.join(LEGACY, "_trace/agent.json"), "utf8")) : {}
  return agent.styleMode === "tailwind" || /tailwindcss/i.test(head)
}

const slug = (v: string | boolean | number) =>
  String(v).replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "v"
const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()
const text = (x: { t?: string } | string | undefined) => (typeof x === "string" ? x : x?.t ?? "").trim()
const uid = (id: string) => `cp_${createHash("sha256").update(`component:${id}`).digest("hex").slice(0, 12)}`

/** Variables a style may use (tokens, the vendored stylesheet's own, Tailwind internals); set before reading renders. */
let knownVars: Set<string> | undefined
const droppedVars = new Map<string, number>()
/** Drop declarations whose var() is defined nowhere: the browser ignores them anyway, so rendering is unchanged. */
const fixStyle = (style: string) => {
  if (!knownVars) return style
  return style.split(";").filter((d) => {
    const bad = [...d.matchAll(/var\(--([\w-]+)/g)].map((m) => m[1]).filter((v) => !v.startsWith("tw-") && !knownVars!.has(v))
    for (const v of bad) droppedVars.set(v, (droppedVars.get(v) ?? 0) + 1)
    return !bad.length
  }).join(";").trim()
}

/** Children of the first element with the given class (pv-host for components, pv-story for page skeletons), cleaned. */
function hostContent(html: string, hostClass = "pv-host"): Nd[] {
  const body = html.slice(Math.max(0, html.search(/<body[\s>]/)))
  const find = (nodes: Nd[]): El | undefined => {
    for (const n of nodes) {
      if (!isEl(n)) continue
      if ((n.attrs.find((a) => a[0] === "class")?.[1] ?? "").split(/\s+/).includes(hostClass)) return n
      const hit = find(n.children)
      if (hit) return hit
    }
  }
  const host = find(parseHtml(body.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "")))
  if (!host) throw new Error(`预览里没有 .${hostClass}`)
  const clean = (n: Nd): Nd => {
    if (!isEl(n)) return n
    const attrs = n.attrs
      .filter(([k]) => !k.startsWith("data-pv-"))
      .map(([k, v]) => (k === "class" && v !== null ? ([k, v.split(/\s+/).filter((c) => c && !c.startsWith("pv-")).join(" ")] as [string, string]) : ([k, v] as [string, string | null])))
      .map(([k, v]) => (k === "style" && v ? ([k, fixStyle(v)] as [string, string]) : ([k, v] as [string, string | null])))
      .filter(([k, v]) => !((k === "class" || k === "style") && v === ""))
    const out: El = { ...n, attrs, children: n.children.map(clean) }
    // the library's own coloured artwork (logos, illustrations): marked so the page check leaves its colours alone
    if (n.tag === "svg" && /\s(?:fill|stroke|stop-color)="(?:#|rgba?\()/i.test(serializeHtml([out])) && !out.attrs.some(([k]) => k === "data-ds-source")) out.attrs = [...out.attrs, ["data-ds-source", null]]
    return out
  }
  const nodes = host.children.map(clean).filter((n) => !("text" in n) || n.text.trim())
  const elements = nodes.filter(isEl)
  // exactly one root element: several top-level nodes are wrapped without changing layout
  if (elements.length === 1 && nodes.length === 1) return nodes
  return [{ tag: "div", attrs: [["style", "display:contents"]], self: false, children: nodes }]
}

/** Paradigm findings that are the source library's own rendering, kept with a reason. */
const WAIVE: Record<string, string> = {
  PARADIGM_LITERAL_COLOR: "源组件库渲染出的行内颜色，原样保留（Tailwind 模式）",
  PARADIGM_CLASS_UNDEFINED: "源组件库的标记类（如 group、peer）或运行时类，本身没有样式",
  PARADIGM_STATES: "源规范的预览没有画这些状态，迁移不补造",
  PARADIGM_DOCS: "源规范没有写用途 / 使用规则（转化报告已记录），待设计补充",
}

export function migrateStorybook(LEGACY: string, OUT: string) {
  const read = <T>(p: string): T => JSON.parse(readFileSync(path.join(LEGACY, p), "utf8")) as T
  const agent = existsSync(path.join(LEGACY, "_trace/agent.json")) ? read<{ cssFile?: string }>("_trace/agent.json") : {}
  const cssFile = (agent.cssFile ?? "vendor.css").replace(/[^\w.-]/g, "") || "vendor.css"

  // compiled stylesheet -> source asset, system declares it
  mkdirSync(path.join(OUT, "assets"), { recursive: true })
  copyFileSync(path.join(LEGACY, "data/preview.css"), path.join(OUT, "assets", cssFile))
  const sysFile = path.join(OUT, "system.json")
  const sys = JSON.parse(readFileSync(sysFile, "utf8"))
  sys.styleMode = "vendored"
  sys.assets = { ...(sys.assets ?? {}), vendoredCss: [cssFile] }
  writeFileSync(sysFile, JSON.stringify(sys, null, 2) + "\n")

  const tokenDoc = JSON.parse(readFileSync(path.join(OUT, "tokens.json"), "utf8")) as { tokens: Record<string, { $value: unknown }> }
  const vendored = readFileSync(path.join(OUT, "assets", cssFile), "utf8")
  knownVars = new Set([
    ...Object.entries(tokenDoc.tokens).flatMap(([n, t]) => (typeof t.$value === "object" && t.$value ? [n, ...Object.keys(t.$value).map((k) => `${n}-${k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}`)] : [n])),
    ...[...vendored.matchAll(/(?:^|[{;\s])--([\w-]+)\s*:/g)].map((m) => m[1]),
  ])
  droppedVars.clear()
  const ix = read<{ groups: string[]; items: string[] }>("data/components/index.json")
  const categories = new Map<string, string[]>()
  const report: { component: string; combos: number; excluded: number; templateChars: number; waived: string[]; errors: string[] }[] = []
  const written: { file: string; c: Component }[] = []
  for (const item of ix.items) {
    const dir = path.dirname(item)
    const spec = read<Spec>(`data/components/${item}`)
    const pv = read<Preview>(`data/components/${dir}/preview.json`)
    const id = kebab(spec.name)
    const variants = pv.variants ?? []
    const st = pv.states && "options" in pv.states ? pv.states : undefined
    const stateKey = st?.key ?? (variants.some((v) => v.key === "state") ? "status" : "state")
    const props = variants.map((v) => ({
      key: v.key, label: v.label,
      values: v.options.map((o) => ({ value: slug(o.value), label: String(o.label) })),
      default: slug(pv.default[v.key] ?? v.options[0].value),
    }))
    const states = st
      ? { key: st.key, label: st.label, default: slug(pv.default[st.key] ?? st.options[0].value), values: st.options.map((o) => ({ value: slug(o.value), label: String(o.label) })) }
      : { key: stateKey, label: "状态", default: "default", values: [{ value: "default", label: "默认" }] }
    // combo keys use the source values; map them to slugs
    const toWhen = (key: string): When => {
      const w: When = {}
      for (const kv of key.split("&").filter(Boolean)) { const [k, v] = kv.split("="); w[k] = slug(v) }
      if (!st) w[stateKey] = "default"
      return w
    }
    const rows = Object.entries(pv.combos).map(([key, file]) => ({ when: toWhen(key), nodes: hostContent(readFileSync(path.join(LEGACY, "data/components", dir, file), "utf8")) }))
    const { template, values } = inferTemplate(rows.map((r) => r.nodes), id)
    const axes = [...props.map((p) => p.key), states.key]
    const f = factor(rows.map((r, i) => ({ when: r.when, v: values[i] })), axes)
    // combinations the preview did not draw
    const all = axes.reduce<When[]>((acc, k) => acc.flatMap((w) => (k === states.key ? states.values : props.find((p) => p.key === k)!.values).map((v) => ({ ...w, [k]: v.value }))), [{}])
    const have = new Set(rows.map((r) => JSON.stringify(axes.map((k) => r.when[k]))))
    const whyOf = (w: When) => {
      const hit = Object.entries(pv.omitted ?? {}).find(([k]) => JSON.stringify(axes.map((a) => toWhen(k)[a])) === JSON.stringify(axes.map((a) => w[a])))
      return hit?.[1].why ?? "源规范的预览没有画这个组合"
    }
    const exclude = all.filter((w) => !have.has(JSON.stringify(axes.map((k) => w[k])))).map((w) => ({ when: w, why: whyOf(w) }))
    const summary = text(spec.summary) || `${spec.title} ${spec.name}`
    const c: Component = {
      $schema: "octo-component/1", uid: uid(id), id, name: spec.title, enName: spec.name, category: spec.group, status: "stable",
      props, states, template,
      ...(Object.keys(f.data).length ? { data: f.data } : {}),
      propData: Object.fromEntries(props.map((p) => [p.key, Object.fromEntries(p.values.map((v) => [v.value, f.axisData[p.key]?.[v.value] ?? {}]))])),
      stateData: Object.fromEntries(states.values.map((v) => [v.value, f.axisData[states.key]?.[v.value] ?? {}])),
      ...(f.overrides.length ? { overrides: f.overrides.map((o) => ({ when: o.when, data: o.data, why: "沿用源组件库的预览：这个组合和按维度推出的值不同" })) } : {}),
      ...(exclude.length ? { exclude } : {}),
      styles: { mode: "vendored", rules: [] },
      // the library's Storybook stories are laid out in a full-width frame (top navigation, pagination, descriptions)
      preview: { width: 1440 },
      docs: { summary, use: (spec.use ?? []).map(text).filter(Boolean), ...(spec.dont?.length ? { dont: spec.dont.map(text).filter(Boolean) } : {}) },
      meta: { importedFrom: `data/components/${dir}`, styleMode: "tailwind" },
    }
    // same check as W12: every combination must render to the captured DOM
    const mismatch = rows.filter((r) => {
      try { return canonical(parseHtml(renderCombo(c, r.when, { attrs: false }).html)) !== canonical(r.nodes) } catch { return true }
    }).map((r) => Object.values(r.when).join("/"))
    const file = `components/${spec.group}/${id}/component.json`
    written.push({ file, c })
    categories.set(spec.group, [...(categories.get(spec.group) ?? []), id])
    report.push({ component: id, combos: rows.length, excluded: exclude.length, templateChars: template.length, waived: [], errors: mismatch.length ? [`RENDER_MISMATCH ${mismatch.length} 个组合渲染结果和源预览不同：${mismatch.slice(0, 3).join("、")}`] : [] })
  }

  const write = (rel: string, data: unknown) => {
    mkdirSync(path.dirname(path.join(OUT, rel)), { recursive: true })
    writeFileSync(path.join(OUT, rel), JSON.stringify(data, null, 2) + "\n")
  }
  const index: IndexFile = { $schema: "octo-index/1", categories: ix.groups.filter((g) => categories.has(g)).map((g, i) => ({ id: g, label: g, order: i + 1, items: categories.get(g)! })) }
  write("components/index.json", index)
  for (const w of written) write(w.file, w.c)

  // paradigm findings that are the library's own rendering become waivers (with the reason); the rest stay errors
  const src = loadSource(OUT)
  const ctx = contextOf(src)
  for (const w of written) {
    const r = validateComponent(w.c, w.file, ctx)
    const codes = [...new Set(r.errors.map((e) => e.code))]
    const waive = codes.filter((code) => WAIVE[code])
    if (waive.length) { w.c.waivers = waive.map((code) => ({ code, why: WAIVE[code] })); write(w.file, w.c) }
    const row = report.find((x) => x.component === w.c.id)!
    row.waived = waive
    row.errors = [...row.errors, ...r.errors.filter((e) => !WAIVE[e.code]).map((e) => `${e.code} ${e.message}`)]
  }
  // page skeletons and blocks: the story's markup as one raw-HTML node (the library's compiled classes, kept as is)
  const patterns: { pattern: string; chars: number }[] = []
  if (existsSync(path.join(LEGACY, "data/patterns/index.json"))) {
    const pix = read<{ groups: string[]; items: string[] }>("data/patterns/index.json")
    const cats = new Map<string, string[]>()
    for (const item of pix.items) {
      const dir = path.dirname(item)
      const spec = read<Spec & { parts?: ({ part?: string; t?: string })[] }>(`data/patterns/${item}`)
      const page = readdirSync(path.join(LEGACY, "data/patterns", dir)).find((f) => f.endsWith(".html"))
      if (!page) continue
      const raw = readFileSync(path.join(LEGACY, "data/patterns", dir, page), "utf8")
      const width = Number(/data-w="(\d+)"/.exec(raw)?.[1] ?? 1440)
      const html = serializeHtml(hostContent(raw, "pv-story"))
      const id = kebab(spec.name)
      const pt: Pattern = {
        $schema: "octo-pattern/1", uid: `pt_${createHash("sha256").update(`pattern:${id}`).digest("hex").slice(0, 12)}`, id, name: spec.title, category: spec.group, status: "stable",
        layout: { region: "page", tag: "div", children: [{ html }] }, contentArea: "page",
        docs: {
          summary: text(spec.summary) || `${spec.title} ${spec.name}`,
          ...(spec.use?.length ? { useWhen: spec.use.map(text).filter(Boolean) } : {}),
          ...(spec.parts?.length ? { structure: spec.parts.map((x) => `${x.part ? `${x.part}：` : ""}${text(x)}`).filter(Boolean) } : {}),
        },
        preview: { width },
        meta: { importedFrom: `data/patterns/${dir}`, styleMode: "tailwind" },
      }
      write(`patterns/${spec.group}/${id}/pattern.json`, pt)
      cats.set(spec.group, [...(cats.get(spec.group) ?? []), id])
      patterns.push({ pattern: id, chars: html.length })
    }
    write("patterns/index.json", { $schema: "octo-index/1", categories: pix.groups.filter((g) => cats.has(g)).map((g, i) => ({ id: g, label: g, order: i + 1, items: cats.get(g)! })) } satisfies IndexFile)
  }
  knownVars = undefined
  // undefined variables in the source renders (e.g. a typo in the source page data): declarations removed, listed here
  const exceptions = [...droppedVars].map(([v, n]) => ({ kind: "undefined-variable", detail: `源预览里 ${n} 处用了不存在的变量 --${v}，浏览器本就忽略这些声明；迁移时删去，显示不变` }))
  return { styleMode: "vendored", cssFile, components: report, patterns, exceptions }
}
