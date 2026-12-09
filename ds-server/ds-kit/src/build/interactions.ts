// 交互对照表（12-09）：从组件片段的差异算出「点一下要切换哪些类名」，供 Agent 包里的通用交互脚本使用。
// 只基于片段：同一片段里重复的兄弟项之间的差异（复选组里勾了的和没勾的、页签里选中的和没选中的），
// 以及同一组件只差一个取值的两个组合之间的差异（开关 off / on、下拉收起 / 展开）。差异只认状态类名
// （on、selected、checked、half、open 这类通用状态词）和 aria-selected / aria-checked / aria-expanded 等属性；算不出就不写，不编造。
import type { Component, StyleRule } from "../core/types.ts"
import { interactionClasses, renderCombos, type Identity } from "../core/render.ts"

// ------------------------------------------------------------------ 片段解析（渲染器输出的规整 HTML）

export type El = { tag: string; attrs: Map<string, string>; classes: string[]; children: El[]; inner: string; text: boolean }

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"])

/** 解析 HTML 片段为元素树；inner 是元素内部的原始 HTML，text 表示子树里有文字。 */
export function parseHtml(html: string): El[] {
  const root: El = { tag: "#root", attrs: new Map(), classes: [], children: [], inner: html, text: false }
  const stack: { el: El; start: number }[] = [{ el: root, start: 0 }]
  const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/g
  for (const m of html.matchAll(re)) {
    if (m[4] !== undefined) {
      if (m[4].trim()) for (const s of stack) s.el.text = true
      continue
    }
    if (m[1]) {
      const tag = m[1].toLowerCase()
      const i = stack.map((s) => s.el.tag).lastIndexOf(tag)
      if (i <= 0) continue
      while (stack.length > i) {
        const s = stack.pop()!
        s.el.inner = html.slice(s.start, m.index)
      }
      continue
    }
    if (!m[2]) continue
    const tag = m[2].toLowerCase()
    const attrs = new Map<string, string>()
    for (const a of (m[3] ?? "").matchAll(/([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs.set(a[1].toLowerCase(), a[2] ?? a[3] ?? a[4] ?? "")
    const el: El = { tag, attrs, classes: (attrs.get("class") ?? "").split(/\s+/).filter(Boolean), children: [], inner: "", text: false }
    stack[stack.length - 1].el.children.push(el)
    if (!VOID.has(tag) && !/\/\s*$/.test(m[3] ?? "")) stack.push({ el, start: m.index! + m[0].length })
  }
  return root.children
}

const walk = (els: El[], f: (e: El) => void) => { for (const e of els) { f(e); walk(e.children, f) } }

// ------------------------------------------------------------------ 状态词

const ON = /^(?:is-)?(?:on|selected|sel|checked|current|cur|active)$|-(?:on|selected|checked|current|active)$/
const MIXED = /^(?:is-)?(?:half|indeterminate|mixed|partial)$|-(?:half|indeterminate|mixed|partial)$/
const OPEN = /^(?:is-)?(?:open|opened|expanded|unfold)$|-(?:open|opened|expanded)$/
/** 跟着状态一起变的属性（值来自片段） */
const STATE_ATTRS = ["aria-selected", "aria-checked", "aria-expanded", "aria-pressed"]
/** 表单输入类组件：按组件 id / 英文名认（通用的组件类型词，不针对某个设计系统） */
const INPUT_RE = /(^|[-_\s])(input|textarea|text-?area|search|select|numeric|number|input-?number|picker|date-?picker|time-?picker|cascader|combobox|auto-?complete|form)([-_\s]|$)/i
const NATIVE = /<(input|textarea|select)\b/i

type Kind3 = "on" | "mixed" | "open"

export type Variant = { classes: string[]; attrs: Record<string, string>; html?: string }
export type InteractionKind = {
  /** 涉及的组件 id */
  components: string[]
  /** multi：各自勾选（复选）· single：组内互斥（单选、页签、分页、菜单）· toggle：单个开关 · expand：展开收起 */
  mode: "multi" | "single" | "toggle" | "expand"
  /** 状态类名所在的元素 */
  target: string
  /** 点击区域（包含 target 的选项、整个开关）；没有时点 target 本身 */
  item?: string
  on: Variant
  off: Variant
  /** 半选（复选的全选项部分选中时） */
  mixed?: Variant
  /** target 是不带文字的状态指示器（复选方块、单选圆点、开关），文字标签在 item 上 */
  indicator?: boolean
  /** 展开时才出现的浮层（expand） */
  panel?: string[]
  /** 依据：哪个组件的哪种差异 */
  from: string[]
}
export type FocusRule = { component: string; target: string; classes: string[] }
export type InputComponent = { component: string; name: string; root: string }
export type Interactions = {
  format: "octo-interactions/1"
  prefix: string
  kinds: InteractionKind[]
  /** 原生输入框获得焦点时，外观元素加上的聚焦类（来自聚焦态片段） */
  focus: FocusRule[]
  /** 片段里已经有原生 input / textarea / select：不加外观重置，也不要求输入类组件放原生控件 */
  nativeForms: boolean
  /** 表单输入类组件（片段是外观，页面里要放原生控件） */
  inputs: InputComponent[]
}

type Ctx = { prefix: string; frozen: Set<string> }
const bare = (c: string, ctx: Ctx) => (ctx.prefix && c.startsWith(ctx.prefix) ? c.slice(ctx.prefix.length) : c)
function stateOf(c: string, ctx: Ctx): Kind3 | null {
  if (ctx.frozen.has(c)) return null
  const n = bare(c, ctx)
  return MIXED.test(n) ? "mixed" : OPEN.test(n) ? "open" : ON.test(n) ? "on" : null
}
const DISABLED = /^(?:is-)?(?:dis|disabled)$|-disabled$/
/** 类名转成 CSS 选择器里的写法（Tailwind 类带 : [ ] ( ) 等，要转义） */
export const cssClass = (c: string) => "." + c.replace(/([^\w-])/g, "\\$1").replace(/^(\d)/, "\\3$1 ")
/** 选择器（.a.b 或逗号分隔的几个）→ 每个复合选择器的类名；tag[role] 这类没有类名的跳过 */
export const selectorClasses = (sel: string): string[][] =>
  sel.split(/(?<!\\),/).map((one) => one.trim().startsWith(".") ? one.trim().split(/(?<!\\)\./).slice(1).map((c) => c.replace(/^\\3(\d) /, "$1").replace(/\\(.)/g, "$1")) : []).filter((x) => x.length)
/** 元素的「身份」：去掉状态类后的类名；没有类名（或只剩禁用类）时用 tag[role] */
function baseOf(e: El, ctx: Ctx): string | null {
  const cls = e.classes.filter((c) => !stateOf(c, ctx) && !ctx.frozen.has(c))
  if (cls.length && !cls.every((c) => DISABLED.test(bare(c, ctx)))) return cls.map(cssClass).join("")
  const role = e.attrs.get("role")
  return role ? `${e.tag}[role="${role}"]` : null
}
const variantOf = (e: El, ctx: Ctx) => ({
  classes: e.classes.filter((c) => stateOf(c, ctx)).sort(),
  attrs: Object.fromEntries(STATE_ATTRS.filter((a) => e.attrs.has(a)).map((a) => [a, e.attrs.get(a)!])),
})
const vkey = (v: { classes: string[]; attrs: Record<string, string> }) => JSON.stringify([v.classes, Object.entries(v.attrs).sort()])

type Obs = {
  components: Set<string>
  variants: Map<string, Variant & { n: number }>
  textful: boolean
  items: Set<string>
  sibling: boolean
  maxOn: number
  panels: Set<string>
  native: Set<string>
  from: Set<string>
}

/** 两棵同身份的树按位置对齐比较：差异记到 diffs；子元素个数不同时，多出来的记到 extras */
function align(a: El, b: El, ctx: Ctx, diffs: [El, El][], extras: El[][]) {
  if (baseOf(a, ctx) && vkey(variantOf(a, ctx)) !== vkey(variantOf(b, ctx))) diffs.push([a, b])
  const n = Math.min(a.children.length, b.children.length)
  for (let i = 0; i < n; i++) {
    const [x, y] = [a.children[i], b.children[i]]
    if (x.tag === y.tag && baseOf(x, ctx) === baseOf(y, ctx)) align(x, y, ctx, diffs, extras)
  }
  if (a.children.length !== b.children.length) extras.push([a, b].flatMap((p) => p.children.slice(n)))
}

const findAll = (els: El[], base: string, ctx: Ctx) => { const out: El[] = []; walk(els, (e) => { if (baseOf(e, ctx) === base) out.push(e) }); return out }
const hasOn = (e: El, ctx: Ctx) => e.classes.some((c) => stateOf(c, ctx) === "on") || ["aria-selected", "aria-checked", "aria-pressed"].some((a) => e.attrs.get(a) === "true")

export function computeInteractions(components: Component[], opts: { prefix: string; identities?: Identity[]; keep?: Set<string>; baseRules?: StyleRule[] }): Interactions {
  const prefix = opts.prefix ? `${opts.prefix}-` : ""
  const obs = new Map<string, Obs>()
  const focus: FocusRule[] = []
  const inputs: InputComponent[] = []
  let nativeForms = false
  const live = components.filter((c) => c.status !== "deprecated")
  for (const c of live) {
    const pfx = c.styles.mode === "vendored" ? "" : prefix
    const combos = renderCombos(c, { prefix: opts.prefix, identities: opts.identities, keep: opts.keep, unframe: true })
    if (combos.some((x) => NATIVE.test(x.html))) nativeForms = true
    const im = interactionClasses(c, [...c.styles.rules, ...(opts.baseRules ?? [])]).map
    const ctx: Ctx = { prefix: pfx, frozen: new Set(Object.keys(im).map((k) => (c.styles.mode === "vendored" ? k : pfx + k))) }
    const sk = c.states.key
    const frozenState = new Set(c.states.values.filter((s) => s.interaction).map((s) => s.value))
    const trees = combos.map((x) => ({ x, els: parseHtml(x.html) }))
    const ob = (t: string) => obs.get(t) ?? obs.set(t, { components: new Set(), variants: new Map(), textful: false, items: new Set(), sibling: false, maxOn: 0, panels: new Set(), native: new Set(), from: new Set() }).get(t)!
    const note = (e: El, o: Obs) => {
      const v = variantOf(e, ctx)
      const k = vkey(v)
      const cur = o.variants.get(k) ?? o.variants.set(k, { ...v, n: 0 }).get(k)!
      cur.n++
      if (e.text) o.textful = true
      else if (cur.html === undefined) cur.html = e.inner
      walk([e], (x) => { if (x.tag === "input" && /^(checkbox|radio)$/.test(x.attrs.get("type") ?? "")) o.native.add(x.attrs.get("type")!) })
      o.components.add(c.id)
    }

    // 1) 同一片段里重复的兄弟项
    for (const { x, els } of trees) {
      if (frozenState.has(x.when[sk])) continue
      walk([{ tag: "#", attrs: new Map(), classes: [], children: els, inner: "", text: false }], (p) => {
        const groups = new Map<string, El[]>()
        for (const k of p.children) { const b = baseOf(k, ctx); if (b) groups.set(`${k.tag}|${b}`, [...(groups.get(`${k.tag}|${b}`) ?? []), k]) }
        for (const list of groups.values()) {
          if (list.length < 2) continue
          const item = baseOf(list[0], ctx)!
          const diffs: [El, El][] = []
          for (const m of list.slice(1)) align(list[0], m, ctx, diffs, [])
          for (const t of new Set(diffs.map(([a]) => baseOf(a, ctx)!))) {
            const o = ob(t)
            o.sibling = true
            o.from.add(`${c.id}：同一片段里的兄弟项`)
            if (t !== item) o.items.add(item)
            for (const m of list) for (const e of findAll([m], t, ctx)) note(e, o)
            o.maxOn = Math.max(o.maxOn, list.filter((m) => findAll([m], t, ctx).some((e) => hasOn(e, ctx))).length)
          }
        }
      })
    }

    // 2) 只差一个取值的两个组合
    const dims = [...c.props.map((p) => p.key), sk]
    for (let i = 0; i < trees.length; i++)
      for (let j = i + 1; j < trees.length; j++) {
        const [A, B] = [trees[i], trees[j]]
        const diff = dims.filter((d) => A.x.when[d] !== B.x.when[d])
        if (diff.length !== 1) continue
        const isFocus = (t: typeof A) => c.states.values.find((s) => s.value === t.x.when[sk])?.interaction === "focus"
        const focusPair = diff[0] === sk && [A, B].some(isFocus) && [A, B].some((t) => t.x.when[sk] === c.states.default)
        if (!focusPair && [A, B].some((t) => frozenState.has(t.x.when[sk]))) continue
        if (A.els.length !== 1 || B.els.length !== 1 || A.els[0].tag !== B.els[0].tag || baseOf(A.els[0], ctx) !== baseOf(B.els[0], ctx)) continue
        if (focusPair) {
          // 聚焦态：只多出来的定格聚焦类（如 .foc），在原生输入框聚焦时加到外观元素上
          const [d, f] = isFocus(A) ? [B, A] : [A, B]
          const pairs: [El, El][] = []
          const walk2 = (a: El, b: El) => {
            if (a.tag !== b.tag) return
            const extra = b.classes.filter((k) => !a.classes.includes(k) && /focus/.test(im[bare(k, { prefix: pfx, frozen: new Set() })] ?? ""))
            if (extra.length) pairs.push([b, a])
            for (let k = 0; k < Math.min(a.children.length, b.children.length); k++) walk2(a.children[k], b.children[k])
          }
          walk2(d.els[0], f.els[0])
          for (const [fe, de] of pairs) {
            const cls = fe.classes.filter((k) => !de.classes.includes(k))
            const base = de.classes.filter((k) => !stateOf(k, { prefix: pfx, frozen: new Set() })).map(cssClass).join("")
            if (base && !focus.some((r) => r.target === base)) focus.push({ component: c.id, target: base, classes: cls })
          }
          continue
        }
        const diffs: [El, El][] = [], extras: El[][] = []
        align(A.els[0], B.els[0], ctx, diffs, extras)
        if (!diffs.length) continue
        const root = A.els[0]
        for (const t of new Set(diffs.map(([a]) => baseOf(a, ctx)!))) {
          const o = ob(t)
          o.from.add(`${c.id}：${diff[0]} ${A.x.when[diff[0]]} / ${B.x.when[diff[0]]}`)
          for (const [a, b] of diffs.filter(([a]) => baseOf(a, ctx) === t)) { note(a, o); note(b, o) }
          const rootBase = baseOf(root, ctx)!
          if (t !== rootBase && findAll([root], t, ctx).length === 1) o.items.add(rootBase)
          const opens = diffs.some(([a, b]) => baseOf(a, ctx) === t && [a, b].some((e) => e.classes.some((k) => stateOf(k, ctx) === "open") || e.attrs.get("aria-expanded") === "true"))
          if (!opens) continue
          for (const list of extras) for (const e of list) { const b = baseOf(e, ctx); if (b) o.panels.add(b) }
          // 浮层两种状态下都在、靠 hidden 属性收起：取触发元素旁边带 hidden 的兄弟元素
          if (!extras.length) for (const [a, b] of diffs.filter(([a]) => baseOf(a, ctx) === t))
            for (const tree of [A.els, B.els]) walk(tree, (p) => {
              if (!p.children.includes(a) && !p.children.includes(b)) return
              for (const s of p.children) { const sb = baseOf(s, ctx); if (s !== a && s !== b && s.attrs.has("hidden") && sb) o.panels.add(sb) }
            })
        }
      }

    // 表单输入类组件
    if (INPUT_RE.test(c.id) || INPUT_RE.test(c.enName)) {
      const r = trees.find((t) => t.x.when[sk] === c.states.default)?.els[0] ?? trees[0]?.els[0]
      if (r?.classes[0]) inputs.push({ component: c.id, name: `${c.name} ${c.enName}`, root: r.classes[0] })
      // 聚焦态片段里加聚焦类的元素就是输入框外观本身（如 .input）：拼到别处（表格工具栏、表单）也要放原生控件
      for (const f of focus.filter((f) => f.component === c.id)) {
        const box = selectorClasses(f.target)[0]?.[0]
        if (box && !inputs.some((x) => x.root === box)) inputs.push({ component: c.id, name: `${c.name} ${c.enName}`, root: box })
      }
    }
  }

  // 观察 → 对照表条目
  const kinds: InteractionKind[] = []
  for (const [target, o] of obs) {
    const vs = [...o.variants.values()]
    const kindOf = (v: Variant) =>
      v.classes.some((k) => stateOf(k, { prefix, frozen: new Set() }) === "mixed") ? "mixed"
        : v.classes.some((k) => stateOf(k, { prefix, frozen: new Set() }) === "open") || v.attrs["aria-expanded"] === "true" ? "open"
        : v.classes.length || ["aria-selected", "aria-checked", "aria-pressed"].some((a) => v.attrs[a] === "true") ? "on" : "off"
    const by = (k: string) => vs.filter((v) => kindOf(v) === k).sort((a, b) => b.n - a.n)
    const off = by("off")[0]
    const open = by("open")[0]
    const on = open ?? by("on")[0]
    // 没见过「关」的样子就不知道切回去是什么样，不写
    if (!off || !on) continue
    const mixed = open ? undefined : by("mixed")[0]
    const clean = (v: Variant & { n?: number }): Variant => ({ classes: v.classes, attrs: v.attrs, ...(o.textful || v.html === undefined ? {} : { html: v.html }) })
    const sameHtml = [on, off, ...(mixed ? [mixed] : [])].every((v) => v.html === off.html)
    const strip = (v: Variant): Variant => (sameHtml ? { classes: v.classes, attrs: v.attrs } : v)
    const mode: InteractionKind["mode"] = open ? "expand"
      : o.native.has("checkbox") || o.maxOn >= 2 || mixed ? "multi"
      : o.native.has("radio") || o.sibling ? "single"
      : "toggle"
    kinds.push({
      components: [...o.components].sort(), mode, target,
      ...(o.items.size ? { item: [...o.items].sort().join(",") } : {}),
      ...(o.items.size && !o.textful ? { indicator: true } : {}),
      on: strip(clean(on)), off: strip(clean(off)), ...(mixed ? { mixed: strip(clean(mixed)) } : {}),
      ...(open && o.panels.size ? { panel: [...o.panels].sort() } : {}),
      from: [...o.from].sort(),
    })
  }
  kinds.sort((a, b) => (a.target < b.target ? -1 : a.target > b.target ? 1 : 0))
  return { format: "octo-interactions/1", prefix, kinds, focus, nativeForms, inputs: nativeForms ? [] : inputs }
}

/** 页面里放进外观里的原生输入框：只做外观重置，不带任何颜色值；零权重，页面自己的样式能覆盖 */
export function inputResetCss(ix: Interactions, rootClass: string) {
  if (ix.nativeForms || !ix.inputs.length) return ""
  const sel = `:where(.${rootClass}) :where(input:not([type=checkbox],[type=radio],[type=range],[type=file],[type=color],[type=button],[type=submit],[type=reset],[type=image],[type=hidden]),textarea,select)`
  return `/* 表单输入：片段是外观，页面在外观里放原生 input / textarea / select；这里只做外观重置，不带颜色 */\n${sel}{box-sizing:border-box;flex:1 1 auto;width:100%;min-width:0;margin:0;padding:0;border:0;outline:0;box-shadow:none;background:transparent;color:inherit;font:inherit;line-height:inherit;letter-spacing:inherit;-webkit-appearance:none;appearance:none}\n:where(.${rootClass}) :where(textarea){resize:vertical}\n${nativeChromeCss(rootClass)}`
}

/**
 * 浏览器自带的输入指示器（12-09）：外观里已经画了日历、清除等图标，浏览器自带的再出现就重复了。
 * 日期 / 时间类：自带日历图标透明并铺满输入框，点输入框任意位置仍能弹出浏览器日历；数字的上下按钮、搜索的清除按钮去掉。
 */
const nativeChromeCss = (rootClass: string) => {
  const r = `:where(.${rootClass})`
  const dt = `:where(input[type=date],input[type=time],input[type=datetime-local],input[type=month],input[type=week])`
  return [
    `/* 浏览器自带的日历图标、数字上下按钮、搜索清除按钮：外观里已经画了图标，自带的隐藏；日期类点输入框任意位置仍能弹出日历 */`,
    `${r} ${dt}{position:relative}`,
    `${r} ${dt}::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:auto;height:auto;margin:0;padding:0;background:transparent;color:transparent;opacity:0;cursor:pointer}`,
    `${r} ${dt}::-webkit-date-and-time-value{text-align:left}`,
    `${r} :where(input[type=number])::-webkit-inner-spin-button,${r} :where(input[type=number])::-webkit-outer-spin-button{-webkit-appearance:none;appearance:none;margin:0}`,
    `${r} :where(input[type=number]){-moz-appearance:textfield;appearance:textfield}`,
    `${r} :where(input[type=search])::-webkit-search-cancel-button,${r} :where(input[type=search])::-webkit-search-decoration{-webkit-appearance:none;appearance:none}`,
  ].join("\n") + "\n"
}

/** 对照表摘要，写进 SKILL.md：本设计系统哪些组件有现成交互 */
export function interactionsSummary(ix: Interactions, names: Map<string, string>) {
  const label: Record<InteractionKind["mode"], string> = { multi: "勾选 / 取消", single: "组内单选", toggle: "开关切换", expand: "展开 / 收起" }
  const byComp = new Map<string, Set<string>>()
  for (const k of ix.kinds) for (const id of k.components) {
    const s = byComp.get(id) ?? byComp.set(id, new Set()).get(id)!
    s.add(label[k.mode] + (k.mode === "multi" ? (k.mixed ? "（含全选、半选）" : "（含全选）") : ""))
  }
  return [...byComp].map(([id, s]) => `${names.get(id) ?? id}：${[...s].join("、")}`)
}

/** 选项类条目：点击区域（带文字标签的整个选项）和状态指示器（复选方块、单选圆点、开关轨道）不是同一个元素 */
export const optionKinds = (ix: Interactions) => ix.kinds.filter((k) => k.item && k.indicator && k.mode !== "expand"
  // 禁用态的选项不需要悬停反馈
  && !selectorClasses(`${k.item},${k.target}`).flat().some((c) => DISABLED.test(c.slice(ix.prefix.length)) || DISABLED.test(c)))

/**
 * 选项悬停 / 按下 / 焦点兜底（12-09）：设计系统没给选项定义悬停、按下时，反馈只加在指示器上，不给整行加底色。
 * 写法和 SKILL.md「页面补充」的统一做法一样（currentColor 8% / 14% 叠加，焦点框用 currentColor），不引入新的颜色值。
 * 设计系统已经给这个选项或它的指示器定义了悬停（含定格类转成的真实悬停）时不产出。
 */
/** 选择器列表按顶层逗号拆开（:is(a, b) 里的不拆） */
const splitTop = (sel: string) => { const out: string[] = []; let d = 0, cur = ""; for (const ch of sel) { if (ch === "(" || ch === "[") d++; if (ch === ")" || ch === "]") d--; if (ch === "," && d === 0) { out.push(cur); cur = "" } else cur += ch } return [...out, cur].filter((x) => x.trim()) }
export function optionFeedbackCss(ix: Interactions, css: string, prefix: string) {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").split("}").map((r) => r.split("{")[0])
  // 已定义：有带该伪类的选择器，它最终作用的元素（最后一段）是指示器，或者就是选项本身
  const parts = rules.flatMap((r) => splitTop(r)).map((one) => { const last = one.trim().split(/\s*[\s>+~]\s*/).pop() ?? ""; return { one, cls: [...last.matchAll(/\.((?:\\.|[\w-])+)/g)].map((m) => m[1].replace(/^\\3(\d) /, "$1").replace(/\\(.)/g, "$1")) } })
  const defined = (pseudo: RegExp, compounds: string[][]) => parts.some((x) => pseudo.test(x.one) && compounds.some((c) => c.length && c.every((k) => x.cls.includes(k))))
  const p = prefix ? `${prefix}-` : ""
  const guard = `:where(:not(.${p}dis):not(.${p}disabled):not(.${p}is-disabled):not([disabled]):not([aria-disabled="true"]))`
  const out: string[] = []
  for (const k of optionKinds(ix)) {
    const items = selectorClasses(k.item!), target = selectorClasses(k.target)
    const cls = [...items, ...target]
    const item = `:is(${k.item})${guard}`, t = `${k.target}${guard}`
    if (!defined(/:hover|:active/, cls)) out.push(
      `${item}:hover ${t}{box-shadow:inset 0 0 0 999px color-mix(in srgb, currentColor 8%, transparent)}`,
      `${item}:active ${t}{box-shadow:inset 0 0 0 999px color-mix(in srgb, currentColor 14%, transparent)}`,
    )
    // 焦点框单独判断：设计系统定义了聚焦样式就不覆盖
    if (!defined(/:focus/, cls)) out.push(`:is(${k.item}):has(:focus-visible) ${k.target},${k.target}:focus-visible{outline:2px solid currentColor;outline-offset:2px}`)
  }
  return out.length ? `/* 选项悬停 / 按下 / 焦点：设计系统未定义，只加在指示器上（复选方块、单选圆点、开关），不给整个选项加底色 */\n${[...new Set(out)].join("\n")}\n` : ""
}
