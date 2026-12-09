// 行内样式里的交互状态 → 状态类。
// 有的组件把「悬停 / 按下」写成某个元素的行内样式（锚点项悬停时 color 变了、回到顶部悬停时 background 变了）。
// 行内样式没法在页面上变成真实的 :hover，所以把这类差异提取出来：
//   · 差异的属性从行内样式移到样式规则：<元素选择器>{属性: 默认值}、<元素选择器>.hover{属性: 悬停值}
//   · 该元素在这个状态下加状态类 hover / active（预览照旧定格显示），构建再把它变成真实 :hover / :active
// 只处理「一个元素的样式变了、其他都没变」的状态；多个元素联动（评分：悬停第 4 颗星，前 4 颗一起亮）属于交互行为，留给交互脚本。
// 预览外观不变：同样的值，只是从行内搬到规则里（由像素对比确认）。
import type { Component, StyleRule } from "../core/types.ts"
import { interactionClasses } from "../core/render.ts"

const STATE_CLASS: Record<string, string> = { hover: "hover", active: "active", focus: "focus" }
const decls = (style: string) =>
  style.split(";").map((d) => d.trim()).filter(Boolean).map((d) => { const i = d.indexOf(":"); return [d.slice(0, i).trim(), d.slice(i + 1).trim()] as [string, string] })
const styleOf = (ds: [string, string][]) => ds.map(([p, v]) => `${p}:${v}`).join(";")
const isStyle = (v: unknown): v is string => typeof v === "string" && /^[\w-]+\s*:/.test(v.trim())

export type StateExtraction = { component: Component; changed: { state: string; label: string; selector: string; props: string[] }[]; skipped: { state: string; label: string; why: string }[] }

export function extractInlineStates(input: Component, baseRules: StyleRule[] = []): StateExtraction {
  const c: Component = structuredClone(input)
  const changed: StateExtraction["changed"] = []
  const skipped: StateExtraction["skipped"] = []
  if (c.styles.mode === "vendored") return { component: c, changed, skipped }
  const missing = interactionClasses(c, [...c.styles.rules, ...baseRules]).missing
  const root = /^\.([A-Za-z_][\w-]*)/.exec(c.styles.rules[0]?.selector ?? "")?.[1] ?? c.id
  for (const m of missing) {
    const s = c.states.values.find((v) => v.value === m.state)!
    const cls = STATE_CLASS[s.interaction ?? ""]
    // compare the original data: an earlier state on the same element (hover before active) has already moved the defaults out
    const def = input.stateData[input.states.default] ?? {}
    const cur = input.stateData[s.value] ?? {}
    const keys = [...new Set([...Object.keys(def), ...Object.keys(cur)])].filter((k) => JSON.stringify(def[k]) !== JSON.stringify(cur[k]))
    if (!cls) { skipped.push({ ...m, why: "不是悬停 / 按下 / 聚焦" }); continue }
    if (keys.length !== 1 || !isStyle(def[keys[0]]) || !isStyle(cur[keys[0]])) {
      skipped.push({ ...m, why: keys.length ? `这个状态改了 ${keys.length} 处（多个元素联动或文案也变），属于交互行为，需要交互脚本` : "和默认状态完全一样" })
      continue
    }
    const k = keys[0]
    const before = new Map(decls(def[k] as string)), after = decls(cur[k] as string)
    const diff = after.filter(([p, v]) => before.get(p) !== v)
    if (!diff.length || diff.some(([p]) => !before.has(p))) { skipped.push({ ...m, why: "差异里有默认状态没有的属性" }); continue }
    // the element that carries style="{{k}}"
    const tagRe = new RegExp(`<([a-zA-Z][\\w-]*)([^>]*?)\\sstyle="\\{\\{${k}\\}\\}"([^>]*)>`)
    const hit = tagRe.exec(c.template)
    if (!hit) { skipped.push({ ...m, why: `模板里找不到 style="{{${k}}}"` }); continue }
    const [open, tag, pre, post] = hit
    const attrs = pre + post
    const classAttr = /\sclass="([^"]*)"/.exec(attrs)?.[1] ?? ""
    const statics = classAttr.split(/\s+/).filter((x) => x && !x.includes("{{"))
    const isRoot = hit.index === c.template.search(/<[a-zA-Z]/)
    const own = isRoot ? root : statics.length ? null : `${root}-${k.replace(/style/i, "").replace(/\d+$/, "") || "part"}`
    const selector = isRoot ? `.${root}` : own ? `.${root} .${own}` : `.${root} ${tag}.${statics.join(".")}`
    const slot = `${k}State`
    // class slot on the element (plus the generated class when it has none)
    const extra = [own && !isRoot && !classAttr.split(/\s+/).includes(own) ? own : "", classAttr.includes(`{{${slot}}}`) ? "" : `{{${slot}}}`].filter(Boolean).join(" ")
    const newOpen = !extra ? open : classAttr || /\sclass="/.test(attrs)
      ? open.replace(/\sclass="([^"]*)"/, (_, v) => ` class="${`${v} ${extra}`.trim()}"`)
      : open.replace(/^<([a-zA-Z][\w-]*)/, `<$1 class="${extra}"`)
    c.template = c.template.replace(open, newOpen)
    const props = new Set(diff.map(([p]) => p))
    const strip = (style: string) => styleOf(decls(style).filter(([p, v]) => !(props.has(p) && before.get(p) === v)))
    // the default values move into the rule; the state value goes into the frozen state rule
    for (const [st, data] of Object.entries(c.stateData)) {
      if (isStyle(data[k])) data[k] = st === s.value ? styleOf(decls(data[k] as string).filter(([p]) => !props.has(p))) : strip(data[k] as string)
      data[slot] = st === s.value ? cls : (data[slot] ?? "")
    }
    // static siblings in the template that match the same selector keep only what differs from the default
    if (!isRoot && !own) {
      c.template = c.template.replace(new RegExp(`<${tag}(\\s[^>]*?)?\\sclass="([^"]*)"([^>]*?)\\sstyle="([^"{]*)"`, "g"), (all, a = "", klass: string, b: string, st: string) =>
        statics.every((x) => klass.split(/\s+/).includes(x)) ? all.replace(`style="${st}"`, `style="${strip(st)}"`) : all)
    }
    const defaults = diff.map(([p]) => ({ prop: p, value: before.get(p)! }))
    const same = c.styles.rules.find((r) => r.selector === selector)
    if (same) same.declarations.push(...defaults.filter((d) => !same.declarations.some((x) => x.prop === d.prop)))
    else c.styles.rules.push({ selector, declarations: defaults })
    c.styles.rules.push({ selector: `${selector}.${cls}`, declarations: diff.map(([prop, value]) => ({ prop, value })) })
    changed.push({ ...m, selector, props: [...props] })
  }
  return { component: c, changed, skipped }
}
