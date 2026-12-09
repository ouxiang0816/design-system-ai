// W12 template tidy-up: a machine-migrated component whose template is several whole alternatives
// ({{#shape1}}…{{/shape1}}{{#shape2}}…) becomes ONE structure with a few variables and optional parts.
// The new template is accepted only when every combination renders to the same DOM as before
// (same elements, attributes and text; empty class / style attributes ignored), so previews stay pixel-identical.
import type { Component, When } from "../core/types.ts"
import { escapeHtml } from "../core/tpl.ts"
import { combos as renderAll, expand } from "../core/combos.ts"

export type El = { tag: string; attrs: [string, string | null][]; self: boolean; children: Nd[] }
export type Nd = El | { text: string } | { comment: string }
export const isEl = (n: Nd): n is El => "tag" in n
const isText = (n: Nd): n is { text: string } => "text" in n

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"])
const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")

/** Small HTML parser for component templates' output (well-formed fragments). */
export function parseHtml(html: string): Nd[] {
  const root: El = { tag: "#root", attrs: [], self: false, children: [] }
  const stack: El[] = [root]
  const ATTR = /([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"'=<`]+)))?/g
  for (const m of html.matchAll(/<!--([\s\S]*?)-->|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"'=<`]+))?)*)\s*(\/?)>|([^<]+)/g)) {
    const top = stack[stack.length - 1]
    if (m[1] !== undefined) { top.children.push({ comment: m[1] }); continue }
    if (m[6] !== undefined) { top.children.push({ text: decode(m[6]) }); continue }
    const tag = m[3].toLowerCase()
    if (m[2]) {
      const i = stack.map((e) => e.tag).lastIndexOf(tag)
      if (i > 0) stack.length = i
      continue
    }
    const el: El = { tag, attrs: [...m[4].matchAll(ATTR)].map((a) => { const v = a[2] ?? a[3] ?? a[4]; return [a[1], v === undefined ? null : decode(v)] as [string, string | null] }), self: !!m[5], children: [] }
    top.children.push(el)
    if (!el.self && !VOID.has(tag)) stack.push(el)
  }
  return root.children
}

/** Canonical DOM text for comparison: empty class/style dropped, class whitespace collapsed, adjacent text joined. */
export function canonical(nodes: Nd[]): string {
  const out: string[] = []
  let text = ""
  const flush = () => { if (text) out.push(`T:${text}`); text = "" }
  for (const n of nodes) {
    if (isText(n)) { text += n.text; continue }
    flush()
    if (!isEl(n)) { out.push(`C:${n.comment}`); continue }
    const attrs = n.attrs
      .map(([k, v]) => [k, k === "class" && v !== null ? v.split(/\s+/).filter(Boolean).join(" ") : v] as const)
      .filter(([k, v]) => !((k === "class" || k === "style") && (v === "" || v === null)))
      .map(([k, v]) => (v === null || (v === "" && k !== "class" && k !== "style" && k !== "value") ? k : `${k}=${JSON.stringify(v)}`))
      .sort() // attribute order does not change rendering
    out.push(`<${n.tag} ${attrs.join(" ")}>${canonical(n.children)}</${n.tag}>`)
  }
  flush()
  return out.join("")
}

const firstClass = (el: El) => (el.attrs.find((a) => a[0] === "class")?.[1] ?? "").split(/\s+/).filter(Boolean)[0]
const camel = (s: string) => s.replace(/[^A-Za-z0-9]+(.)?/g, (_m, c: string | undefined) => (c ? c.toUpperCase() : "")).replace(/^[A-Z]/, (c) => c.toLowerCase())
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Weighted LCS alignment of one child list against the current skeleton. */
function align(skel: { proto: Nd }[], list: Nd[]): ([number, number] | [number, -1] | [-1, number])[] {
  const score = (a: Nd, b: Nd) => {
    if (isText(a) && isText(b)) return 2
    if (isEl(a) && isEl(b) && a.tag === b.tag) return firstClass(a) === firstClass(b) ? 3 : 1
    if (!isEl(a) && !isText(a) && !isEl(b) && !isText(b)) return a.comment === b.comment ? 2 : 0
    return 0
  }
  const n = skel.length, m = list.length
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) {
      const s = score(skel[i].proto, list[j])
      dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1], s ? dp[i + 1][j + 1] + s : 0)
    }
  const out: ([number, number] | [number, -1] | [-1, number])[] = []
  let i = 0, j = 0
  while (i < n || j < m) {
    if (i < n && j < m) {
      const s = score(skel[i].proto, list[j])
      if (s && dp[i][j] === dp[i + 1][j + 1] + s) { out.push([i++, j++]); continue }
    }
    if (i < n && (j >= m || dp[i][j] === dp[i + 1][j])) out.push([i++, -1])
    else out.push([-1, j++])
  }
  return out
}

type Values = (Record<string, unknown> | undefined)[]

/** Merge, per combo, a child list (undefined = parent not present in that combo). Returns template text. */
function mergeLists(lists: (Nd[] | undefined)[], values: Values, names: Set<string>, ctx: string): string {
  type Item = { proto: Nd; members: Map<number, Nd> }
  let skel: Item[] = []
  lists.forEach((list, ci) => {
    if (!list) return
    const next: Item[] = []
    for (const [a, b] of align(skel, list)) {
      if (a >= 0 && b >= 0) { skel[a].members.set(ci, list[b]); next.push(skel[a]) }
      else if (a >= 0) next.push(skel[a])
      else next.push({ proto: list[b], members: new Map([[ci, list[b]]]) })
    }
    skel = next
  })
  const name = (base: string) => {
    let n = base, i = 2
    while (names.has(n)) n = `${base}${i++}`
    names.add(n)
    return n
  }
  const present = lists.map((l) => !!l)
  const set = (k: string, f: (ci: number) => unknown) => present.forEach((p, ci) => { if (p) (values[ci] ??= {})[k] = f(ci) })
  let tpl = ""
  for (const it of skel) {
    const all = present.every((p, ci) => !p || it.members.has(ci))
    if (isText(it.proto)) {
      const vs = present.map((p, ci) => (p ? ((it.members.get(ci) as { text: string } | undefined)?.text ?? "") : undefined))
      const defined = vs.filter((v): v is string => v !== undefined)
      if (all && defined.every((v) => v === defined[0])) { tpl += escapeHtml(defined[0]); continue }
      const k = name(`${ctx}Text`)
      set(k, (ci) => vs[ci])
      tpl += `{{${k}}}`
      continue
    }
    if (!isEl(it.proto)) {
      const body = `<!--${it.proto.comment}-->`
      if (all) { tpl += body; continue }
      const k = name(`show${cap(ctx)}Note`)
      set(k, (ci) => it.members.has(ci))
      tpl += `{{#${k}}}${body}{{/${k}}}`
      continue
    }
    const els = new Map([...it.members].map(([ci, n]) => [ci, n as El]))
    const base = camel(firstClass(it.proto) ?? it.proto.tag) || it.proto.tag
    let open = `<${it.proto.tag}`
    const attrNames = [...new Set([...els.values()].flatMap((e) => e.attrs.map((a) => a[0])))]
    for (const an of attrNames) {
      const vals = [...els].map(([ci, e]) => [ci, e.attrs.find((a) => a[0] === an)] as const)
      const has = vals.every(([, a]) => a)
      const strs = vals.map(([, a]) => (a ? a[1] : undefined))
      if (has && strs.every((v) => v === strs[0])) { open += strs[0] === null ? ` ${an}` : ` ${an}="${escapeHtml(strs[0])}"`; continue }
      if (an === "class") {
        const lists2 = vals.map(([ci, a]) => [ci, (a?.[1] ?? "").split(/\s+/).filter(Boolean)] as const)
        // contiguous common prefix only: the variable holds everything after it
        const first = lists2[0][1]
        let n = 0
        while (n < first.length && lists2.every(([, l]) => l[n] === first[n])) n++
        const common = first.slice(0, n)
        const k = name(`${base}Class`)
        const byCi = new Map(lists2.map(([ci, l]) => [ci, l.slice(common.length).join(" ")]))
        set(k, (ci) => byCi.get(ci))
        open += ` class="${[...common, `{{${k}}}`].join(" ")}"`
        continue
      }
      // boolean attributes (disabled, checked…): written bare or as ="" — both mean "on"
      if (an !== "value" && strs.every((v) => v === null || v === undefined || v === "")) {
        const k = name(`${base}${cap(camel(an))}`)
        const byCi = new Map(vals.map(([ci, a]) => [ci, !!a]))
        set(k, (ci) => byCi.get(ci) ?? false)
        open += `{{#${k}}} ${an}{{/${k}}}`
        continue
      }
      const k = name(`${base}${cap(camel(an))}`)
      const byCi = new Map(vals.map(([ci, a]) => [ci, a?.[1] ?? ""]))
      set(k, (ci) => byCi.get(ci) ?? "")
      if (has) { open += ` ${an}="{{${k}}}"`; continue }
      // optional attribute: its own flag, so an empty value still renders the attribute
      const on = name(`has${cap(k)}`)
      const present = new Map(vals.map(([ci, a]) => [ci, !!a]))
      set(on, (ci) => present.get(ci) ?? false)
      open += `{{#${on}}} ${an}="{{${k}}}"{{/${on}}}`
    }
    const self = it.proto.self
    const inner = self || VOID.has(it.proto.tag) ? "" : mergeLists(lists.map((_l, ci) => els.get(ci)?.children), values, names, base)
    const body = self ? `${open}/>` : VOID.has(it.proto.tag) ? `${open}>` : `${open}>${inner}</${it.proto.tag}>`
    if (all) { tpl += body; continue }
    const k = name(`show${cap(base)}`)
    set(k, (ci) => it.members.has(ci))
    tpl += `{{#${k}}}${body}{{/${k}}}`
  }
  return tpl
}

/** Split per-combo values into data / propData / stateData / overrides (majority value per axis value, exceptions as overrides). */
export function factor(rows: { when: When; v: Record<string, unknown> }[], axes: string[]) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r.v)))].sort()
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const data: Record<string, unknown> = {}
  const axisData: Record<string, Record<string, Record<string, unknown>>> = Object.fromEntries(axes.map((a) => [a, {}]))
  const overrides = new Map<string, { when: When; data: Record<string, unknown> }>()
  for (const k of keys) {
    const defined = rows.filter((r) => r.v[k] !== undefined)
    if (defined.every((r) => same(r.v[k], defined[0].v[k]))) { data[k] = defined[0].v[k]; continue }
    let best: { axis: string; map: Map<string, unknown>; hits: number } | undefined
    for (const a of axes) {
      const map = new Map<string, unknown>()
      for (const val of new Set(defined.map((r) => r.when[a]))) {
        const counts = new Map<string, number>()
        for (const r of defined.filter((r) => r.when[a] === val)) counts.set(JSON.stringify(r.v[k]), (counts.get(JSON.stringify(r.v[k])) ?? 0) + 1)
        map.set(val, JSON.parse([...counts].sort((x, y) => y[1] - x[1])[0][0]))
      }
      const hits = defined.filter((r) => same(map.get(r.when[a]), r.v[k])).length
      if (!best || hits > best.hits) best = { axis: a, map, hits }
    }
    for (const [val, x] of best!.map) (axisData[best!.axis][val] ??= {})[k] = x
    for (const r of defined) if (!same(best!.map.get(r.when[best!.axis]), r.v[k])) {
      const key = JSON.stringify(r.when)
      const o = overrides.get(key) ?? { when: r.when, data: {} }
      o.data[k] = r.v[k]
      overrides.set(key, o)
    }
  }
  return { data, axisData, overrides: [...overrides.values()] }
}

/** One template for several renders (DOM trees) of the same component, plus each render's variable values. */
export function inferTemplate(trees: Nd[][], name: string) {
  const values: Values = trees.map(() => ({}))
  const template = mergeLists(trees, values, new Set(["slot"]), camel(name))
  return { template, values: values.map((v) => v ?? {}) }
}

/** Serialize nodes back to HTML (attribute values escaped). */
export function serializeHtml(nodes: Nd[]): string {
  return nodes.map((n) => {
    if (isText(n)) return escapeHtml(n.text)
    if (!isEl(n)) return `<!--${n.comment}-->`
    const attrs = n.attrs.map(([k, v]) => (v === null ? ` ${k}` : ` ${k}="${escapeHtml(v)}"`)).join("")
    if (n.self) return `<${n.tag}${attrs}/>`
    if (VOID.has(n.tag)) return `<${n.tag}${attrs}>`
    return `<${n.tag}${attrs}>${serializeHtml(n.children)}</${n.tag}>`
  }).join("")
}

/** Number of whole alternatives a template has at its top level ({{#shapeN}} sections, or optional sibling roots). */
export function shapeCount(template: string) {
  const shapes = new Set([...template.matchAll(/\{\{#(shape\d+)\}\}/g)].map((m) => m[1])).size
  return shapes
}

export type UnifyResult = { ok: boolean; component: Component; before: number; after: number; keys: number; mismatches: string[] }

/** One structure for a component's template; ok only when every combo renders the same DOM. */
export function unifyComponent(c: Component): UnifyResult {
  const before = shapeCount(c.template)
  const rendered = renderAll(c)
  const trees = rendered.map((x) => parseHtml(x.html))
  const { template, values } = inferTemplate(trees, c.id)
  const axes = [...c.props.map((p) => p.key), c.states.key]
  const f = factor(rendered.map((x, i) => ({ when: x.when, v: values[i] ?? {} })), axes)
  const propData = Object.fromEntries(c.props.map((p) => [p.key, Object.fromEntries(p.values.map((v) => [v.value, f.axisData[p.key][v.value] ?? {}]))]))
  const stateData = Object.fromEntries(c.states.values.map((v) => [v.value, f.axisData[c.states.key][v.value] ?? {}]))
  const next: Component = {
    ...c, template,
    data: Object.keys(f.data).length ? f.data : undefined,
    propData, stateData,
    overrides: f.overrides.length ? f.overrides.map((o) => ({ when: o.when, data: o.data, why: "整理模板后保留的组合差异（与 v6 预览一致）" })) : undefined,
  }
  if (!next.data) delete next.data
  if (!next.overrides) delete next.overrides
  const after = renderAll(next)
  const mismatches = rendered.flatMap((x, i) => (canonical(parseHtml(x.html)) === canonical(parseHtml(after[i]?.html ?? "")) ? [] : [x.key]))
  if (expand(next).length !== rendered.length) mismatches.push("组合数量变化")
  return { ok: !mismatches.length, component: next, before, after: shapeCount(template), keys: Object.keys(f.data).length + new Set(Object.values(f.axisData).flatMap((x) => Object.values(x).flatMap((d) => Object.keys(d)))).size, mismatches }
}
