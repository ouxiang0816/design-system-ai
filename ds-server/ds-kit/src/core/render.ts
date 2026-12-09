// Renderer (W2): component combos, root attributes (data-ds-component / data-pixso-*), slots, class prefixing, CSS output.
// Pure string work — no browser. Browser checks live in renderCheck.ts.
import type { Component, StyleRule, When } from "./types.ts"
import { expand, comboKey, type Combo } from "./combos.ts"
import { escapeHtml, render as renderTpl, topLevelElements } from "./tpl.ts"

export type RenderOptions = {
  /** add data-ds-component and data-pixso-* on the root element (default true) */
  attrs?: boolean
  /** class prefix for Agent output, e.g. "gts" -> gts-btn */
  prefix?: string
  /** slot contents overriding slots[].default */
  slots?: Record<string, unknown>
  /** linked components' identity classes: nested elements carrying one get that component's attributes */
  identities?: Identity[]
  /** W14: classes that are never prefixed (a vendored library's compiled classes) */
  keep?: Set<string>
  /** remove preview frame wrappers around the component (see unframe): for page use — Agent snippets, skeletons */
  unframe?: boolean
}

export type Identity = { id: string; cls: string; attrs: [string, string][] }

/** Identity classes of the linked components (from design.pixso.identityClass). */
export const identitiesOf = (components: Component[]): Identity[] =>
  components.flatMap((c) => {
    const ic = c.design?.pixso?.identityClass
    return ic ? [{ id: c.id, cls: ic, attrs: rootAttributes(c, {}) }] : []
  })

/**
 * Tag every start tag that carries an identity class.
 * - no data-ds-component yet: gets the identity component's attributes (a button inside Dialog -> Button)
 * - another component's root without its own Pixso link (Dropdown, Loading on a .btn): keeps its data-ds-component
 *   and gets the identity component's data-pixso-* so it still imports into Pixso as that design component
 * - a root with its own Pixso link: untouched
 */
export function tagIdentities(html: string, ids?: Identity[]) {
  if (!ids?.length) return html
  return html.replace(/<([a-zA-Z][\w-]*)(\s[^>]*?)?(\/?)>/g, (m, tag: string, rest = "", self: string) => {
    if (/\sdata-pixso-node-id=/.test(rest)) return m
    const cls = /\sclass="([^"]*)"/.exec(rest)?.[1].split(/\s+/) ?? []
    const hit = ids.find((x) => cls.includes(x.cls))
    if (!hit) return m
    const owned = /\sdata-ds-component=/.test(rest)
    const add = hit.attrs.filter(([k]) => !owned || k.startsWith("data-pixso-"))
    if (!owned) return `<${tag}${add.map(([k, v]) => ` ${k}="${escapeHtml(v)}"`).join("")}${rest}${self}>`
    return `<${tag}${rest.replace(/(\sdata-ds-component="[^"]*")/, (a: string) => a + add.map(([k, v]) => ` ${k}="${escapeHtml(v)}"`).join(""))}${self}>`
  })
}

/** Attributes injected on a component's root element for one combination. */
export function rootAttributes(c: Component, when: When): [string, string][] {
  const out: [string, string][] = [["data-ds-component", c.id]]
  const p = c.design?.pixso
  if (!p) return out
  out.push(["data-pixso-file-key", p.fileKey], ["data-pixso-node-id", p.nodeId])
  if (p.componentKey) out.push(["data-pixso-component-key", p.componentKey])
  if (p.designName) out.push(["data-pixso-name", p.designName])
  const variant = Object.entries(p.variantMap ?? {})
    .map(([axis, m]) => (when[axis] !== undefined && m.values[when[axis]] !== undefined ? `${m.pixsoProp}=${m.values[when[axis]]}` : undefined))
    .filter(Boolean)
  if (variant.length) out.push(["data-pixso-variant", variant.join(", ")])
  return out
}

/** Insert attributes into the first start tag of an HTML fragment (existing attributes are kept, never duplicated). */
export function addRootAttributes(html: string, attrs: [string, string][]) {
  return html.replace(/^(\s*<[a-zA-Z][\w-]*)([^>]*)>/, (_m, open: string, rest: string) => {
    const add = attrs.filter(([k]) => !new RegExp(`\\s${k}=`).test(rest)).map(([k, v]) => ` ${k}="${escapeHtml(v)}"`).join("")
    return `${open}${add}${rest}>`
  })
}

const unescapeAttr = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")

/** Prefix every class in class="…" attributes. */
export const prefixClasses = (html: string, prefix?: string, keep?: Set<string>) =>
  prefix ? html.replace(/class="([^"]*)"/g, (_m, v: string) => `class="${v.split(/\s+/).filter(Boolean).map((c) => (keep?.has(unescapeAttr(c)) ? c : `${prefix}-${c}`)).join(" ")}"`) : html

// ---------------------------------------------------------------- preview frames
// A preview may wrap the component in frame elements that only arrange it on the preview stage (pv-* classes: a max
// width, a fixed height, room for an open panel, a static modal…). On a page those frames are wrong (a header held to
// 720px), so snippets and skeletons drop them. A frame is a root element whose classes, apart from the component's root
// class, are all pv-* (a classless element directly inside a frame counts too), with no other attribute, no text and
// exactly one element inside. A frame holding several examples side by side (a gallery) is the component's content and
// stays. The component's root class moves onto the element inside, where the root attributes are added afterwards.
const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"])
const OPEN = /^<([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*>/
export const rootClassOf = (c: Component) => /^\.([A-Za-z_][\w-]*)$/.exec(c.styles?.rules?.[0]?.selector.trim() ?? "")?.[1]
export function unframe(html: string, rootClass?: string): string {
  // the chain of wrapper candidates from the root down: only a class attribute, classes among the root class and pv-*,
  // no text, exactly one element inside
  const chain: { inner: string; classes: string[] }[] = []
  let cur = html.trim()
  for (;;) {
    const m = OPEN.exec(cur)
    if (!m || VOID_TAGS.has(m[1].toLowerCase()) || topLevelElements(cur) !== 1 || !cur.endsWith(`</${m[1]}>`)) break
    const attrs = [...m[2].matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)]
    if (attrs.some((a) => a[1] !== "class")) break
    const classes = (attrs[0]?.[2] ?? attrs[0]?.[3] ?? "").split(/\s+/).filter(Boolean)
    if (classes.some((k) => !k.startsWith("pv-") && k !== rootClass)) break
    const inner = cur.slice(m[0].length, cur.length - `</${m[1]}>`.length).trim()
    if (!inner.startsWith("<") || topLevelElements(inner) !== 1) break
    chain.push({ inner, classes })
    cur = inner
  }
  // unwrap down to the last real frame (a pv-* class), plus classless layers right inside it
  let k = chain.map((x) => x.classes.some((c) => c.startsWith("pv-"))).lastIndexOf(true)
  if (k < 0) return html
  while (k + 1 < chain.length && !chain[k + 1].classes.length) k++
  const out = chain[k].inner
  // only when what is left is the component itself: an inner element still carrying pv-* (a gallery item with its
  // caption) is preview arrangement too, and the whole thing stays as it is
  if (/^<[a-zA-Z][\w-]*[^>]*?\sclass\s*=\s*"[^"]*\bpv-/.test(OPEN.exec(out)?.[0] ?? "")) return html
  const carried = [...new Set(chain.slice(0, k + 1).flatMap((x) => x.classes.filter((c) => !c.startsWith("pv-"))))]
  if (!carried.length) return out
  const m = OPEN.exec(out)!
  return /\sclass\s*=\s*"/.test(m[2])
    ? out.replace(/^(<[a-zA-Z][\w-]*[^>]*?\sclass\s*=\s*")/, `$1${carried.join(" ")} `)
    : out.replace(/^<([a-zA-Z][\w-]*)/, `<$1 class="${carried.join(" ")}"`)
}

/** Render one combination (defaults for any axis not given). */
export function renderCombo(c: Component, when: When = {}, opts: RenderOptions = {}): Combo {
  const full: When = Object.fromEntries([
    ...c.props.map((p) => [p.key, when[p.key] ?? p.default]),
    [c.states.key, when[c.states.key] ?? c.states.default],
  ])
  const key = comboKey(c, full)
  const x = expand(c).find((e) => e.key === key)
  if (!x) throw new Error(`组合 ${key} 不存在（可能被 exclude 排除）`)
  const data = { ...x.data, slot: { ...(x.data.slot as object), ...(opts.slots ?? {}) } }
  let html = renderTpl(c.template, data)
  if (opts.unframe) html = unframe(html, rootClassOf(c))
  if (opts.attrs !== false) html = tagIdentities(addRootAttributes(html, rootAttributes(c, full)), opts.identities)
  // a vendored component's classes are the source library's compiled classes: never prefixed
  return { ...x, data, html: c.styles.mode === "vendored" ? html : prefixClasses(html, opts.prefix, opts.keep) }
}

/** Render every combination. */
export const renderCombos = (c: Component, opts: RenderOptions = {}): Combo[] =>
  expand(c).map((x) => renderCombo(c, x.when, opts))

// ---------------------------------------------------------------- CSS

export type CssOptions = {
  prefix?: string
  /** frozen state class -> real pseudo-class, e.g. { hover: ":hover", active: ":active", focus: ":focus-visible" } */
  pseudo?: Record<string, string>
  /** classes that mean "disabled"; real pseudo rules exclude them */
  disabled?: string[]
  /** twin for the rule at this index (shared base rules: decided per component that uses them, see baseTwins) */
  twinOf?: (index: number) => { selector: string; important?: string[] } | undefined
  /**
   * frozen class -> props the default state sets inline (so a real :hover rule can't beat it); the twin forces those with !important.
   * The preview drops the inline value in the frozen state, a real page can't — see interactionClasses.
   */
  important?: Record<string, string[]>
}

const prefixSelector = (sel: string, prefix?: string) => (prefix ? sel.replace(/\.([A-Za-z_][\w-]*)/g, `.${prefix}-$1`) : sel)

/** Shared styles' @keyframes -> CSS text (empty when there are none). */
export const keyframesCss = (kf?: { name: string; frames: { at: string; declarations: { prop: string; value: string }[] }[] }[]) =>
  (kf ?? []).map((k) => `@keyframes ${k.name}{${k.frames.map((f) => `${f.at}{${f.declarations.map((d) => `${d.prop}:${d.value}`).join(";")}}`).join("")}}`).join("\n")

/** Style rules -> CSS text. With `pseudo`, a rule on a frozen state class also gets a real pseudo-class twin. */
export function rulesCss(rules: StyleRule[], opts: CssOptions = {}): string {
  const lines: string[] = []
  for (const [i, r] of rules.entries()) {
    const body = r.declarations.map((d) => `${d.prop}:${d.value}`).join(";")
    lines.push(`${prefixSelector(r.selector, opts.prefix)}{${body}}`)
    const t = opts.twinOf ? opts.twinOf(i) : opts.pseudo ? ((sel) => (sel ? { selector: sel, important: importantFor(r.selector, opts.pseudo!, opts.important) } : undefined))(twinSelector(r.selector, opts.pseudo, opts.disabled)) : undefined
    if (t) lines.push(`${prefixSelector(t.selector, opts.prefix)}{${r.declarations.map((d) => `${d.prop}:${d.value}${blocks(d.prop, t.important) ? " !important" : ""}`).join(";")}}`)
  }
  return lines.join("\n") + "\n"
}

/** A declaration the default state's inline style would override (`border-color` also covers `border`, and the other way round). */
const blocks = (prop: string, important?: string[]) => !!important?.some((p) => p === prop || p.startsWith(`${prop}-`) || prop.startsWith(`${p}-`))
/** Props to force on a twin: those blocked by inline styles for any frozen class in the selector. */
const importantFor = (sel: string, pseudo: Record<string, string>, important?: Record<string, string[]>) =>
  [...sel.matchAll(/\.([A-Za-z_][\w-]*)/g)].flatMap((m) => (pseudo[m[1]] && important?.[m[1]]) || [])

/** Split a selector list at top-level commas (not inside :not(…) / :is(…)). */
/** Split a selector list at top-level commas only (":where(.a, .b)" and "[x='a,b']" stay whole). */
export const splitList = (sel: string) => {
  const out: string[] = []
  let depth = 0, cur = ""
  for (const ch of sel) {
    if (ch === "(" || ch === "[") depth++
    if (ch === ")" || ch === "]") depth--
    if (ch === "," && depth === 0) { out.push(cur.trim()); cur = ""; continue }
    cur += ch
  }
  return [...out, cur.trim()].filter(Boolean)
}

/**
 * The real-interaction twin of a selector that uses a frozen state class: `.btn.primary.hover` → `.btn.primary:not(.disabled)…:hover`,
 * `.nv.hover .i` → `.nv:not(…):hover .i`. The pseudo-class replaces the frozen class in the same compound selector, and only when that
 * compound still has something else to match (a bare `.hover` would match everything). Unprefixed in, unprefixed out.
 */
export function twinSelector(sel: string, pseudo: Record<string, string>, disabled = ["disabled", "dis"]): string | undefined {
  // :where() keeps the guard at zero specificity: the twin weighs exactly what the frozen rule weighs (.hover → :hover),
  // so it wins and loses against the other rules the same way the preview does
  const notDisabled = `:where(${disabled.map((d) => `:not(.${d})`).join("")}:not([disabled]))`
  const parts = splitList(sel).flatMap((part) => {
    for (const [cls, ps] of Object.entries(pseudo)) {
      const re = new RegExp(`\\.${cls.replace(/[-]/g, "\\-")}(?![\\w-])`)
      const m = re.exec(part)
      if (!m) continue
      // the compound selector around the match: between the previous and next combinator
      const start = Math.max(...[" ", ">", "+", "~"].map((c) => part.lastIndexOf(c, m.index))) + 1
      const ends = [" ", ">", "+", "~"].map((c) => part.indexOf(c, m.index)).filter((i) => i >= 0)
      const end = ends.length ? Math.min(...ends) : part.length
      // the same frozen class repeated right next to it (`.t.hov.hov`, written twice for weight) is one state, not two classes;
      // only the simple selectors glued to this one count (stop at a combinator, a comma or a bracket: `:not(:has(.x.focus))` is another compound)
      const after = m.index + m[0].length
      const stops = [" ", ">", "+", "~", "(", ")", ","].map((c) => part.indexOf(c, after)).filter((i) => i >= 0)
      const glued = stops.length ? Math.min(...stops) : part.length
      const repeats = new RegExp(re.source, "g")
      const rest = part.slice(start, m.index) + part.slice(after, glued).replace(repeats, "") + part.slice(glued, end)
      if (!/[\w\]*]/.test(rest.replace(/:[\w-]+(\([^)]*\))?/g, ""))) continue
      // every repeat becomes the pseudo-class too (`:hover:hover` weighs what `.hov.hov` weighed), so no frozen class is left behind
      const tail = part.slice(after, glued).replace(repeats, ps)
      return [part.slice(0, m.index) + notDisabled + ps + tail + part.slice(glued)]
    }
    return []
  })
  return parts.length ? parts.join(",") : undefined
}

const PSEUDO: Record<string, string> = { hover: ":hover", active: ":active", focus: ":focus-visible" }
const classesIn = (html: string) => new Set([...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/).filter(Boolean)))
/** `.cls` used as a modifier somewhere: attached to another simple selector in the same compound (`.btn.hover`, `tr.hover`). */
const modifierIn = (rules: StyleRule[], cls: string) => {
  const re = new RegExp(`[\\w\\])-]\\.${cls.replace(/[-]/g, "\\-")}(?![\\w-])|\\.${cls.replace(/[-]/g, "\\-")}(?=[.\\[:])`)
  return rules.some((r) => re.test(r.selector))
}

/**
 * Frozen state class → real pseudo-class for one component. Found by rendering: an interactive state's combo (hover / active / focus)
 * against the default state's combo with the same other axes; a class that only the interactive one has, that no default-state combo
 * uses, and that the styles use as a modifier is that state's class. Works however the data is laid out (stateData, propData,
 * overrides). `rules` are the styles that can carry it (the component's own + shared base styles).
 */
const tagsIn = (html: string) => [...html.matchAll(/<([a-zA-Z][\w-]*)((?:[^>"]|"[^"]*")*)>/g)].map((m) => ({
  classes: (/\sclass="([^"]*)"/.exec(m[2])?.[1] ?? "").split(/\s+/).filter(Boolean),
  style: new Map((/\sstyle="([^"]*)"/.exec(m[2])?.[1] ?? "").split(";").map((d) => d.split(":")).filter((d) => d.length > 1).map(([p, ...v]) => [p.trim(), v.join(":").trim()] as [string, string])),
}))

export function interactionClasses(c: Component, rules: StyleRule[] = c.styles.rules): { map: Record<string, string>; missing: { state: string; label: string }[]; important: Record<string, string[]> } {
  const combos = renderCombos(c, { attrs: false })
  const sk = c.states.key
  const defaults = combos.filter((x) => x.when[sk] === c.states.default)
  const inDefault = new Set(defaults.flatMap((x) => [...classesIn(x.html)]))
  const found = new Map<string, Set<string>>()
  const blocked = new Map<string, Set<string>>()
  const missing: { state: string; label: string }[] = []
  for (const s of c.states.values) {
    const ps = s.interaction && PSEUDO[s.interaction]
    if (!ps) continue
    let hit = false
    for (const h of combos.filter((x) => x.when[sk] === s.value)) {
      const d = defaults.find((x) => Object.entries(h.when).every(([k, v]) => k === sk || x.when[k] === v))
      if (!d) continue
      const base = classesIn(d.html)
      const here: string[] = []
      for (const cls of classesIn(h.html)) {
        if (base.has(cls) || inDefault.has(cls) || !modifierIn(rules, cls)) continue
        ;(found.get(cls) ?? found.set(cls, new Set()).get(cls)!).add(ps)
        here.push(cls)
        hit = true
      }
      // an inline value in the default state that the frozen state drops or changes on the same element: a real :hover can't beat it
      const [dt, ht] = [tagsIn(d.html), tagsIn(h.html)]
      if (here.length && dt.length === ht.length)
        ht.forEach((e, j) => {
          const cls = here.find((k) => e.classes.includes(k))
          if (!cls) return
          for (const [prop, v] of dt[j].style) if (v && e.style.get(prop) !== v) (blocked.get(cls) ?? blocked.set(cls, new Set()).get(cls)!).add(prop)
        })
    }
    if (!hit) missing.push({ state: s.value, label: s.label })
  }
  // a class that stands for two different interactions can't become one pseudo-class
  const map = Object.fromEntries([...found].filter(([, v]) => v.size === 1).map(([k, v]) => [k, [...v][0]]))
  const important = Object.fromEntries([...blocked].filter(([k]) => map[k]).map(([k, v]) => [k, [...v]]))
  return { map, missing, important }
}

/** Kept for callers of the W8 API: the frozen-class map from the component's own rules. */
export function pseudoMap(c: Component): Record<string, string> {
  return interactionClasses(c).map
}

/**
 * Real-interaction twins for the shared base rules. A base rule gets a twin for a component when the rule's other classes all appear in
 * that component's renders (the component uses the rule) and the component maps the frozen class to a pseudo-class. When components
 * disagree about what a class means on the same rule (`ph` = hover in one, focus in another), no twin is made and it is reported.
 */
export function baseTwins(base: StyleRule[], components: Component[]): { twins: Map<number, { selector: string; important: string[] }>; rules: StyleRule[]; conflicts: { selector: string; cls: string }[] } {
  const users = components.filter((c) => c.styles.mode !== "vendored").map((c) => ({
    classes: new Set(renderCombos(c, { attrs: false }).flatMap((x) => [...classesIn(x.html)])),
    ...((r) => ({ map: r.map, important: r.important }))(interactionClasses(c, [...c.styles.rules, ...base])),
  }))
  const out: StyleRule[] = []
  const twins = new Map<number, { selector: string; important: string[] }>()
  const conflicts: { selector: string; cls: string }[] = []
  for (const [i, r] of base.entries()) {
    const named = [...r.selector.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1])
    const meaning = new Map<string, Set<string>>()
    const important = new Set<string>()
    for (const u of users)
      for (const cls of named) {
        const ps = u.map[cls]
        if (!ps || !named.filter((n) => n !== cls).every((n) => u.classes.has(n))) continue
        ;(meaning.get(cls) ?? meaning.set(cls, new Set()).get(cls)!).add(ps)
        for (const p of u.important[cls] ?? []) important.add(p)
      }
    const pseudo: Record<string, string> = {}
    for (const [cls, v] of meaning) {
      if (v.size > 1) conflicts.push({ selector: r.selector, cls })
      else pseudo[cls] = [...v][0]
    }
    const twin = Object.keys(pseudo).length ? twinSelector(r.selector, pseudo) : undefined
    if (twin) { out.push({ ...r, selector: twin }); twins.set(i, { selector: twin, important: [...important] }) }
  }
  return { twins, rules: out, conflicts }
}
