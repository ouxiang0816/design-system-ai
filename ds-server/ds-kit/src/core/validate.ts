// The validator (spec §12). One implementation serves the converter self-check, admin import,
// Agent management tools and publish. Browser render checks (RENDER_EMPTY / RENDER_OVERFLOW) live in the renderer (W2).
import type { Component, Issue, Level, Pattern, PatternNode, Result, Source, StyleRule, System, Token } from "./types.ts"
import { schemaIssues } from "./schemas.ts"
import { cycles, refsIn, resolve, textStylesOf } from "./tokens.ts"
import { classesInHtml, classesOf, fallbacksIn, literalIn, varsIn } from "./css.ts"
import { combos } from "./combos.ts"
import { interactionClasses, splitList } from "./render.ts"
import { TemplateError, topLevelElements } from "./tpl.ts"
import { loadSource } from "./io.ts"

const issue = (code: string, level: Level, file: string, path: string, message: string, hint?: string): Issue => ({ code, level, file, path, message, ...(hint ? { hint } : {}) })
const finish = (all: Issue[]): Result => {
  const errors = all.filter((i) => i.level === "error")
  const warnings = all.filter((i) => i.level === "warning")
  return { ok: errors.length === 0, errors, warnings }
}

export type Context = {
  tokens: Record<string, Token>
  baseClasses: Set<string>
  /** class -> component id that owns it (from other components' style rules) */
  ownedByOthers: Map<string, string>
  vendoredClasses: Set<string>
  /** CSS custom properties declared by style rules (e.g. --st in .st-error); var() may reference them */
  localVars: Set<string>
  system?: System
  componentIds?: Map<string, Component>
  /** shared base style rules (a frozen state class may be styled there) */
  baseRules?: StyleRule[]
}

// ---------------------------------------------------------------- styles

/** A fallback is only used when its variable is not defined: then the fallback is what the page really shows. */
function fallbackLiteral(value: string, ctx: Context) {
  for (const f of fallbacksIn(value)) {
    if (ctx.tokens[f.name] || ctx.localVars.has(f.name)) continue
    const lit = literalIn(f.fallback)
    if (lit) return { ...lit, match: `${lit.match}（--${f.name} 没有定义，实际用的是这个兜底值）` }
  }
  return undefined
}

function styleIssues(rules: StyleRule[], file: string, base: string, ctx: Context): Issue[] {
  const out: Issue[] = []
  // an unbalanced selector or a brace in a value makes the browser drop this rule and the rules after it
  const balanced = (x: string) => { let a = 0, b = 0; for (const ch of x) { a += ch === "(" ? 1 : ch === ")" ? -1 : 0; b += ch === "[" ? 1 : ch === "]" ? -1 : 0; if (a < 0 || b < 0) return false } return a === 0 && b === 0 }
  rules.forEach((r, i) => {
    if (!balanced(r.selector) || /[{}]/.test(r.selector)) out.push(issue("STYLE_SYNTAX", "error", file, `${base}/${i}/selector`, `选择器「${r.selector}」括号不配对，浏览器会丢掉这条和后面的样式`))
    r.declarations.forEach((d, j) => { if (/[{}]/.test(d.value) || !balanced(d.value)) out.push(issue("STYLE_SYNTAX", "error", file, `${base}/${i}/declarations/${j}/value`, `「${r.selector} { ${d.prop} }」的值括号不配对，浏览器会丢掉这条和后面的样式`)) })
  })
  rules.forEach((r, i) =>
    r.declarations.forEach((d, j) => {
      const p = `${base}/${i}/declarations/${j}/value`
      const lit = literalIn(d.value) ?? fallbackLiteral(d.value, ctx)
      if (lit?.kind === "color") out.push(issue("PARADIGM_LITERAL_COLOR", "error", file, p, `写死了颜色 ${lit.match}（${r.selector} { ${d.prop} }）`, "改用颜色 Token，可按值查找最接近的语义 Token"))
      // 写死的尺寸不报：按源规范原样保留（2026-12-03 决定：源规范写固定数值的，组件就保持固定数值）
      for (const name of varsIn(d.value)) {
        if (name.startsWith("tw-")) continue
        const t = ctx.tokens[name]
        if (!t && ctx.localVars.has(name)) continue
        if (!t) out.push(issue("REF_TOKEN_MISSING", "error", file, p, `引用了不存在的 Token --${name}（${r.selector}）`))
        else if (t.tier === "primitive") out.push(issue("TOKEN_TIER", "warning", file, p, `直接引用了原始值 Token --${name}`, "组件应引用语义或组件层 Token"))
      }
      for (const rule of ctx.system?.domainRules ?? []) {
        if (rule.scope === "agent" || rule.check?.kind !== "forbidValue") continue
        if (rule.check.props && !rule.check.props.includes(d.prop)) continue
        if (new RegExp(rule.check.pattern).test(d.value)) out.push(issue("PARADIGM_DOMAIN_RULE", rule.level ?? "error", file, p, `违反领域规则「${rule.text}」`))
      }
    }),
  )
  return out
}

/** style="…" attributes inside rendered HTML: no literal colours (fixed sizes are kept as the spec wrote them), and every var() must be a token or a declared custom property. */
function htmlStyleIssues(html: string, file: string, p: string, ctx: Context, seen = new Set<string>()): Issue[] {
  const out: Issue[] = []
  for (const m of html.matchAll(/\sstyle="([^"]*)"/g)) {
    const v = m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&")
    if (seen.has(v)) continue
    seen.add(v)
    const lit = literalIn(v) ?? fallbackLiteral(v, ctx)
    if (lit?.kind === "color") out.push(issue("PARADIGM_LITERAL_COLOR", "error", file, p, `行内样式写死了颜色 ${lit.match}`, "行内样式里的颜色也只能用 Token"))
    for (const name of varsIn(v)) if (!ctx.tokens[name] && !ctx.localVars.has(name) && !name.startsWith("tw-")) out.push(issue("REF_TOKEN_MISSING", "error", file, p, `行内样式引用了不存在的 Token --${name}`))
  }
  return out
}

// ---------------------------------------------------------------- unsafe HTML
// 组件模板和页面骨架会原样出现在设计系统网站的预览、Agent 包和生成的页面里，不能带可执行内容：
// 否则任何能改设计系统的人（导入包、Agent 提案）都能借别人打开网站时的身份做事。不能豁免（waivers 对它无效）。
const UNSAFE: { re: RegExp; what: string }[] = [
  { re: /<\s*script\b/i, what: "<script> 脚本" },
  { re: /<\s*(iframe|frame|frameset|object|embed|applet|portal)\b/i, what: "内嵌页面或插件（iframe / object / embed）" },
  { re: /<\s*(base|meta|link)\b/i, what: "<base> / <meta> / <link>（可改变页面地址、跳转或加载外部资源）" },
  { re: /<[^>]*\s(on[a-z]+)\s*=/i, what: "事件属性（onclick、onerror 等）" },
  { re: /(href|src|action|formaction|xlink:href|data)\s*=\s*["']?\s*(javascript|vbscript|data:text\/html)/i, what: "javascript: / data:text/html 地址" },
  { re: /\ssrcdoc\s*=/i, what: "srcdoc 属性" },
]
export function unsafeHtmlIssues(html: string, file: string, p: string): Issue[] {
  const text = html.replace(/&#(x?)([0-9a-f]+);?/gi, (_, x: string, n: string) => String.fromCharCode(parseInt(n, x ? 16 : 10))).replace(/&colon;/gi, ":")
  return UNSAFE.filter((u) => u.re.test(text)).map((u) =>
    issue("UNSAFE_HTML", "error", file, p, `含有可执行或不安全的内容：${u.what}`, "组件模板和页面骨架只能是静态的 HTML 和样式；交互效果用状态类表达，不能写脚本"))
}

function inlineStyleIssues(value: unknown, file: string, p: string, ctx: Context): Issue[] {
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => inlineStyleIssues(v, file, `${p}/${k}`, ctx))
  if (typeof value !== "string" || !p.endsWith("/style")) return []
  const lit = typeof value === "string" ? literalIn(value) ?? fallbackLiteral(value, ctx) : undefined
  if (lit?.kind !== "color") return []
  return [issue("PARADIGM_LITERAL_COLOR", "error", file, p, `行内样式写死了颜色 ${lit.match}`, "行内样式里的颜色也只能用 Token")]
}

// ---------------------------------------------------------------- component

/** Validate one component definition (a candidate or a stored one). */
// 给整个页面（html / body）设背景、尺寸、边距、滚动的公共样式：多半是源规范展示页的外壳混了进来（预览格发灰、尺寸异常），
// 少数是规范本身的页面底色。只提醒，由人确认（见转化 Skill references/失败案例.md 案例 1）
const PAGE_SEL = /^(html|body)([:\[][^\s>+~]*)?$/
const PAGE_PROP = /^(background(-color|-image)?|(min-|max-)?(height|width)|margin|padding|overflow(-[xy])?)$/
function pageStyleIssues(rules: StyleRule[]): Issue[] {
  return rules.flatMap((r, i) => {
    if (!splitList(r.selector).some((s) => PAGE_SEL.test(s.trim()))) return []
    const props = r.declarations.filter((d) => PAGE_PROP.test(d.prop) && !/^0(px)?$/.test(d.value.trim())).map((d) => d.prop)   // margin:0 这类清零不算
    return props.length ? [issue("STYLE_PAGE_LEVEL", "warning", "styles/base.json", `/rules/${i}/selector`, `公共样式「${r.selector}」给整个页面设了 ${props.join("、")}：会作用到每个预览格和 Agent 生成的页面`, "如果来自源规范的展示页 / 文档站外壳，在转化时排除；确属规范的页面底色可以保留")] : []
  })
}

export function validateComponent(c: Component, file: string, ctx: Context): Result {
  const out: Issue[] = schemaIssues("component", c, file)
  if (out.length) return finish(out)

  const axisKeys = new Set([...c.props.map((p) => p.key), c.states.key])
  c.props.forEach((p, i) => {
    const values = p.values.map((v) => v.value)
    if (new Set(values).size !== values.length) out.push(issue("ID_DUPLICATE", "error", file, `/props/${i}/values`, `「${p.label}」的取值有重复`))
    if (!values.includes(p.default)) out.push(issue("REF_PROP_VALUE", "error", file, `/props/${i}/default`, `「${p.label}」的默认值 ${p.default} 不在取值里`))
    for (const v of values) if (!c.propData[p.key]?.[v]) out.push(issue("PARADIGM_DATA_MISSING", "error", file, `/propData/${p.key}/${v}`, `${p.label}=${v} 缺少 propData`))
  })
  const states = c.states.values.map((s) => s.value)
  if (!states.includes(c.states.default)) out.push(issue("REF_PROP_VALUE", "error", file, "/states/default", `默认状态 ${c.states.default} 不在状态里`))
  for (const s of states) if (!c.stateData[s]) out.push(issue("PARADIGM_DATA_MISSING", "error", file, `/stateData/${s}`, `状态 ${s} 缺少 stateData`))
  const interactive = states.length > 1
  for (const need of ["default", "hover", "disabled"])
    if (interactive && !states.includes(need)) out.push(issue("PARADIGM_STATES", "error", file, "/states/values", `交互组件缺少状态 ${need}`, "至少要有默认、悬停、禁用"))

  const valuesOf = (k: string) => (k === c.states.key ? states : c.props.find((p) => p.key === k)?.values.map((v) => v.value) ?? [])
  ;[...(c.overrides ?? []).map((o, i) => ({ when: o.when, p: `/overrides/${i}/when` })), ...(c.exclude ?? []).map((e, i) => ({ when: e.when, p: `/exclude/${i}/when` }))].forEach(({ when, p }) => {
    for (const [k, v] of Object.entries(when)) {
      if (!axisKeys.has(k)) out.push(issue("REF_PROP_VALUE", "error", file, `${p}/${k}`, `条件里的维度 ${k} 不存在`))
      else if (!valuesOf(k).includes(v)) out.push(issue("REF_PROP_VALUE", "error", file, `${p}/${k}`, `条件里的取值 ${k}=${v} 不存在`))
    }
  })

  if (!c.docs.summary.trim()) out.push(issue("PARADIGM_DOCS", "error", file, "/docs/summary", "缺少用途说明 docs.summary"))
  if (!c.docs.use.length) out.push(issue("PARADIGM_DOCS", "error", file, "/docs/use", "缺少使用规则 docs.use"))

  out.push(...styleIssues(c.styles.rules, file, "/styles/rules", ctx))
  for (const [k, v] of [["data", c.data], ["propData", c.propData], ["stateData", c.stateData]] as const) out.push(...inlineStyleIssues(v, file, `/${k}`, ctx))
  ;(c.overrides ?? []).forEach((o, i) => out.push(...inlineStyleIssues(o.data, file, `/overrides/${i}/data`, ctx)))
  ;(c.styles.overrides ?? []).forEach((o, i) => {
    for (const name of varsIn(o.value)) if (!ctx.tokens[name]) out.push(issue("REF_TOKEN_MISSING", "error", file, `/styles/overrides/${i}/value`, `引用了不存在的 Token --${name}`))
  })

  // render every combination
  let rendered: ReturnType<typeof combos> = []
  try {
    rendered = combos(c)
  } catch (e) {
    if (e instanceof TemplateError) out.push(issue("RENDER_TEMPLATE", "error", file, "/template", `模板语法错误：${e.message}`))
    else throw e
    return finish(out)
  }
  const own = new Set(c.styles.rules.flatMap((r) => [...classesOf(r.selector)]))
  const ic = c.design?.pixso?.identityClass
  if (ic) {
    const missing = rendered.filter((x) => !rootClassesOf(x.html).includes(ic)).map((x) => x.key)
    if (missing.length) out.push(issue("PIXSO_IDENTITY", "error", file, "/design/pixso/identityClass", `识别类 ${ic} 不在这些组合的根元素上：${missing.slice(0, 5).join("、")}${missing.length > 5 ? " 等" : ""}`, "识别类必须出现在每个组合的根元素上"))
  }
  const reportedClass = new Set<string>()
  const seenStyles = new Set<string>()
  const unsafe = new Set<string>()
  for (const x of rendered) {
    for (const i of unsafeHtmlIssues(x.html, file, "/template")) if (!unsafe.has(i.message)) { unsafe.add(i.message); out.push({ ...i, message: `组合 ${x.key} ${i.message}` }) }
    out.push(...htmlStyleIssues(x.html, file, "/template", ctx, seenStyles))
    const n = topLevelElements(x.html)
    if (n !== 1) out.push(issue("RENDER_TEMPLATE", "error", file, "/template", `组合 ${x.key} 渲染出 ${n} 个根元素，必须恰好 1 个`))
    for (const cls of classesInHtml(x.html)) {
      if (reportedClass.has(cls)) continue
      const defined = own.has(cls) || ctx.baseClasses.has(cls) || (c.styles.mode === "vendored" && ctx.vendoredClasses.has(cls))
      if (!own.has(cls) && ctx.ownedByOthers.has(cls) && !ctx.baseClasses.has(cls)) {
        out.push(issue("PARADIGM_CLASS_BORROWED", "error", file, "/template", `组合 ${x.key} 借用了组件 ${ctx.ownedByOthers.get(cls)} 的类 ${cls}`))
        reportedClass.add(cls)
      } else if (!defined) {
        out.push(issue("PARADIGM_CLASS_UNDEFINED", "error", file, "/template", `组合 ${x.key} 用了没有样式定义的类 ${cls}`, "在本组件 styles.rules 里补样式，或改用基础样式里的类"))
        reportedClass.add(cls)
      }
    }
    for (const rule of ctx.system?.domainRules ?? []) {
      if (rule.scope === "agent" || rule.check?.kind !== "forbidClass") continue
      const hit = rule.check.classes.filter((k) => classesInHtml(x.html).has(k))
      if (hit.length) out.push(issue("PARADIGM_DOMAIN_RULE", rule.level ?? "error", file, "/template", `组合 ${x.key} 违反领域规则「${rule.text}」（${hit.join(", ")}）`))
    }
  }
  // identical renders for different variant values (state-only differences are expected)
  const byHtml = new Map<string, string[]>()
  for (const x of rendered) byHtml.set(x.html, [...(byHtml.get(x.html) ?? []), x.key])
  for (const keys of byHtml.values()) {
    const propParts = new Set(keys.map((k) => k.split("&").slice(0, c.props.length).join("&")))
    if (propParts.size > 1) out.push(issue("COMBO_DUPLICATE", "warning", file, "/propData", `不同变体渲染结果完全相同：${keys.join("、")}`))
  }
  // 悬停 / 按下 / 聚焦要能在生成的页面上真实生效：构建只能把「状态类」变成 :hover 等，只改行内样式的状态做不到
  if (c.styles.mode !== "vendored" && !(ctx.system?.styleMode === "vendored"))
    for (const m of interactionClasses(c, [...c.styles.rules, ...(ctx.baseRules ?? [])]).missing)
      out.push(issue("INTERACTION_NO_CLASS", "warning", file, "/states", `「${m.label}」状态没有用状态类表达（只改了行内样式，或和默认一样），生成的页面上鼠标操作时不会有这个效果`, "把这个状态和默认的差异写成状态类（如 .xxx.hover），构建会自动生成真实的 :hover / :active"))
  // 可点的组件（按钮、页签、复选框、单选、开关、链接、菜单项…）规范里没有悬停 / 按下：只提示，不阻断，不补造样式值。
  // 生成页面时由 Skill 的「交付前自查与补全」按统一写法兜底，这里列出来请设计师补进规范。
  const lacking = interactionGaps(c, rendered.map((x) => x.html), [...c.styles.rules, ...(ctx.baseRules ?? [])])
  if (lacking.length)
    out.push(issue("INTERACTION_STATE_MISSING", "warning", file, "/states", `可点击组件「${c.name}」规范里没有${lacking.join("、")}状态，生成页面时会用 Skill 的统一兜底写法（不是设计系统的样式）`, `建议设计师在规范里补上${lacking.join("、")}状态的样式`))
  const waived = new Map((c.waivers ?? []).map((w) => [w.code, w.why]))
  return finish(dedupe(out).map((i) => (i.level === "error" && i.code !== "UNSAFE_HTML" && waived.has(i.code) ? { ...i, level: "warning" as const, message: `${i.message}（已豁免：${waived.get(i.code)}）` } : i)))
}

/**
 * 通用的「能点」判断，只看组件自己（根元素），不因为里面放了按钮就算（对话框、表格、表单不算）：
 * 组件名是常见的可点组件，或根元素是可点的标签 / role，或作用在根元素上的样式有 cursor:pointer。
 */
const CLICKABLE_ROOT = /^\s*<(button|a|select|summary|label)[\s>]|^\s*<input[^>]*type="(checkbox|radio|button|submit)"|^\s*<[a-zA-Z][\w-]*[^>]*\srole="(button|tab|checkbox|radio|switch|menuitem|option|link)"/i
const CLICKABLE_NAME = /^(button|btn|tabs?|checkbox|radio|switch|toggle|link|menu|menu-?item|pagination|segmented|dropdown|select|chip)$/i
export function interactionGaps(c: Component, htmls: string[], rules: StyleRule[]): string[] {
  if (c.styles.mode === "vendored") return []
  const used = new Set(htmls.flatMap((h) => [...classesInHtml(h)]))
  const roots = new Set(htmls.flatMap((h) => rootClassesOf(h)))
  const usesRule = (r: StyleRule) => { const k = [...classesOf(r.selector)]; return k.length > 0 && k.every((x) => used.has(x)) }
  // 规则的最后一段（被选中的元素）落在根元素的类上
  const onRoot = (r: StyleRule) => splitList(r.selector).some((part) => { const last = part.trim().split(/[\s>+~]+/).pop() ?? ""; const k = [...classesOf(last)]; return k.length > 0 && k.every((x) => roots.has(x)) })
  const clickable = CLICKABLE_NAME.test(c.id) || CLICKABLE_NAME.test(c.enName ?? "") || htmls.some((h) => CLICKABLE_ROOT.test(h))
    || rules.some((r) => usesRule(r) && onRoot(r) && r.declarations.some((d) => d.prop === "cursor" && d.value.trim() === "pointer"))
  if (!clickable) return []
  const has = (kind: "hover" | "active", words: string[]) =>
    c.states.values.some((s) => s.interaction === kind || words.includes(s.value))
    || rules.some((r) => usesRule(r) && new RegExp(`:${kind}\\b`).test(r.selector))
  const gaps: string[] = []
  if (!has("hover", ["hover"])) gaps.push("悬停")
  if (!has("active", ["active", "pressed"])) gaps.push("按下")
  return gaps
}

export const rootClassesOf = (html: string) => (/^\s*<[a-zA-Z][\w-]*[^>]*?\sclass="([^"]*)"/.exec(html)?.[1] ?? "").split(/\s+/).filter(Boolean)

/** Identity classes across the source: no two linked components share one; show everywhere else a class occurs. */
function identityIssues(src: Source): Issue[] {
  const out: Issue[] = []
  const owners = new Map<string, string>()
  for (const { file, data: c } of src.components) {
    const ic = c.design?.pixso?.identityClass
    if (!ic) continue
    if (owners.has(ic)) { out.push(issue("PIXSO_IDENTITY", "error", file, "/design/pixso/identityClass", `识别类 ${ic} 已被组件 ${owners.get(ic)} 使用`)); continue }
    owners.set(ic, c.id)
    const where: string[] = []
    for (const { data: o } of src.components) {
      if (o.id === c.id) continue
      try { if (combos(o).some((x) => classesInHtml(x.html).has(ic))) where.push(o.name) } catch { /* reported elsewhere */ }
    }
    for (const { data: p } of src.patterns) {
      let hit = false
      walk(p.layout, "", (n) => { if ("html" in n && classesInHtml(n.html).has(ic)) hit = true })
      if (hit) where.push(`骨架「${p.name}」`)
    }
    if (where.length) out.push(issue("PIXSO_IDENTITY", "warning", file, "/design/pixso/identityClass", `识别类 ${ic} 还出现在：${where.join("、")}；这些位置的元素会自动带上 ${c.name} 的关联属性，导入 Pixso 时还原成 ${c.name}`, "确认这些位置确实是这个组件；不是的话换一个更专属的识别类"))
  }
  return out
}

const dedupe = (xs: Issue[]) => [...new Map(xs.map((x) => [`${x.file}|${x.code}|${x.path}|${x.message}`, x])).values()]

// ---------------------------------------------------------------- pattern

function walk(n: PatternNode, p: string, fn: (n: PatternNode, p: string) => void) {
  fn(n, p)
  if ("children" in n) (n.children ?? []).forEach((ch, i) => walk(ch, `${p}/children/${i}`, fn))
  if ("repeat" in n) walk(n.node, `${p}/node`, fn)
}

export function validatePattern(pt: Pattern, file: string, ctx: Context): Result {
  const out: Issue[] = schemaIssues("pattern", pt, file)
  if (out.length) return finish(out)
  const own = new Set((pt.styles?.rules ?? []).flatMap((r) => [...classesOf(r.selector)]))
  const regions = new Set<string>()
  // W14: in a vendored (compiled Tailwind) system, skeleton HTML uses the library's compiled classes
  const vendoredSystem = ctx.system?.styleMode === "vendored"
  const defined = (cls: string) => own.has(cls) || ctx.baseClasses.has(cls) || (vendoredSystem && ctx.vendoredClasses.has(cls))
  walk(pt.layout, "/layout", (n, p) => {
    if ("region" in n) {
      if (regions.has(n.region)) out.push(issue("ID_DUPLICATE", "error", file, `${p}/region`, `区域 ${n.region} 重复`))
      regions.add(n.region)
      for (const cls of (n.class ?? "").split(/\s+/).filter(Boolean))
        if (!defined(cls)) out.push(issue("PARADIGM_CLASS_UNDEFINED", "error", file, `${p}/class`, `区域 ${n.region} 用了没有样式定义的类 ${cls}`))
    }
    if ("text" in n) for (const cls of (n.class ?? "").split(/\s+/).filter(Boolean))
      if (!defined(cls)) out.push(issue("PARADIGM_CLASS_UNDEFINED", "error", file, `${p}/class`, `文字节点用了没有样式定义的类 ${cls}`))
    if ("component" in n) {
      const comp = ctx.componentIds?.get(n.component)
      if (!comp) { out.push(issue("REF_COMPONENT_MISSING", "error", file, `${p}/component`, `引用的组件 ${n.component} 不存在`)); return }
      if (comp.status === "deprecated") out.push(issue("COMPONENT_DEPRECATED_USED", "warning", file, `${p}/component`, `组件 ${n.component} 已停用，骨架里请换成其他组件`))
      for (const [k, v] of Object.entries(n.props ?? {})) {
        const axis = comp.props.find((a) => a.key === k)
        if (!axis) out.push(issue("REF_PROP_VALUE", "error", file, `${p}/props/${k}`, `组件 ${n.component} 没有维度 ${k}`))
        else if (!axis.values.some((x) => x.value === v)) out.push(issue("REF_PROP_VALUE", "error", file, `${p}/props/${k}`, `组件 ${n.component} 的 ${k} 没有取值 ${v}`))
      }
      if (n.state && !comp.states.values.some((s) => s.value === n.state)) out.push(issue("REF_PROP_VALUE", "error", file, `${p}/state`, `组件 ${n.component} 没有状态 ${n.state}`))
    }
    // the library renders geometry inline; in a vendored system literal sizes in skeleton HTML are reported, not blocking
    // skeleton HTML copied from the source pages: literal geometry and an undefined variable render exactly as in the source,
    // so in a vendored system they are reported (warning) instead of blocking the import
    if ("html" in n) out.push(...unsafeHtmlIssues(n.html, file, `${p}/html`))
    if ("text" in n) out.push(...unsafeHtmlIssues(n.text, file, `${p}/text`))
    if ("component" in n && n.slots) out.push(...unsafeHtmlIssues(JSON.stringify(n.slots).replace(/\\"/g, '"'), file, `${p}/slots`))
    if ("html" in n) out.push(...htmlStyleIssues(n.html, file, `${p}/html`, ctx).map((i) => (vendoredSystem && (i.code.startsWith("PARADIGM_LITERAL") || i.code === "REF_TOKEN_MISSING") ? { ...i, level: "warning" as const, hint: "源页面原样带来的，和源规范显示一致；需要时在源规范里修正" } : i)))
    if ("html" in n) for (const cls of classesInHtml(n.html)) {
      if (ctx.ownedByOthers.has(cls) && !own.has(cls)) out.push(issue("PARADIGM_CLASS_BORROWED", "error", file, `${p}/html`, `原始 HTML 用了组件 ${ctx.ownedByOthers.get(cls)} 的类 ${cls}，请改为组件节点`))
      else if (!defined(cls)) out.push(issue("PARADIGM_CLASS_UNDEFINED", "error", file, `${p}/html`, `原始 HTML 用了没有样式定义的类 ${cls}`))
    }
  })
  if (!regions.has(pt.contentArea)) out.push(issue("REF_PROP_VALUE", "error", file, "/contentArea", `内容区 ${pt.contentArea} 不是骨架里的区域`))
  out.push(...styleIssues(pt.styles?.rules ?? [], file, "/styles/rules", ctx))
  return finish(out)
}

// ---------------------------------------------------------------- tokens and text

function tokenIssues(src: Source): Issue[] {
  const out: Issue[] = []
  const t = src.tokens?.tokens ?? {}
  const groups = new Set((src.tokens?.groups ?? []).map((g) => g.id))
  const themes = new Set(src.system?.themes ?? [])
  for (const [name, tok] of Object.entries(t)) {
    const p = `/tokens/${name}`
    if (!groups.has(tok.group)) out.push(issue("SCHEMA_INVALID", "error", "tokens.json", `${p}/group`, `分组 ${tok.group} 不在 groups 里`))
    for (const r of refsIn(tok.$value)) {
      if (!t[r]) { out.push(issue("REF_TOKEN_MISSING", "error", "tokens.json", `${p}/$value`, `${name} 引用了不存在的 Token ${r}`)); continue }
      if (tok.$type !== "typography" && t[r].$type !== tok.$type) out.push(issue("REF_TYPE", "error", "tokens.json", `${p}/$value`, `${name}（${tok.$type}）引用了类型不同的 ${r}（${t[r].$type}）`))
      if (tok.tier === "primitive") out.push(issue("TOKEN_TIER", "warning", "tokens.json", `${p}/$value`, `原始值层 Token ${name} 不应引用其他 Token`))
    }
    for (const m of Object.keys(tok.modes ?? {})) if (themes.size && !themes.has(m)) out.push(issue("SCHEMA_INVALID", "error", "tokens.json", `${p}/modes/${m}`, `主题 ${m} 不在 system.themes 里`))
  }
  for (const c of cycles(t)) out.push(issue("REF_CYCLE", "error", "tokens.json", `/tokens/${c[0]}`, `Token 循环引用：${c.join(" → ")}`))
  // 文字样式完整性：有字号却没有行高、没有字体家族时提醒（以前会无声地在网站上显示成空白）
  if (src.tokens) {
    const styles = textStylesOf(src.tokens)
    const noLh = styles.filter((s) => !s.lineHeight).map((s) => s.name)
    if (styles.length && noLh.length) out.push(issue("TYPOGRAPHY_INCOMPLETE", "warning", "tokens.json", "/tokens", `${noLh.length} 个字号没有配对的行高：${noLh.slice(0, 6).join("、")}${noLh.length > 6 ? " 等" : ""}`, "按 font-line-height-<字号后缀> 补行高 Token；源规范没写行高的，在转化报告里记为源规范问题"))
    if (styles.length && !Object.values(t).some((x) => x.$type === "fontFamily")) out.push(issue("TYPOGRAPHY_INCOMPLETE", "warning", "tokens.json", "/tokens", "没有字体家族 Token（fontFamily）", "补一个 font-family-* Token；源规范没写字体的，在转化报告里记为源规范问题"))
  }
  // W11 aliases: an old name may not come back as a real token, and must lead to a token that exists
  const aliases = src.tokens?.aliases ?? {}
  for (const [old, a] of Object.entries(aliases)) {
    if (t[old]) out.push(issue("ALIAS_CONFLICT", "error", "tokens.json", `/aliases/${old}`, `旧名 ${old} 又被用作 Token 名`, "换一个名字，或等旧名到期（删掉 aliases 里这一项）后再用"))
    let to = a.to
    for (let i = 0; i < 10 && !t[to] && aliases[to]; i++) to = aliases[to].to
    if (!t[to]) out.push(issue("ALIAS_TARGET_MISSING", "error", "tokens.json", `/aliases/${old}`, `旧名 ${old} 指向的 ${a.to} 不存在`))
  }
  return out
}

function textIssues(file: string, p: string, text: string, tokens: Record<string, Token>): Issue[] {
  const literal = new Map<string, string>()
  for (const name of Object.keys(tokens)) {
    const v = resolve(tokens, name)
    if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) && tokens[name].tier !== "primitive" && !literal.has(v.toLowerCase())) literal.set(v.toLowerCase(), name)
  }
  const body = text.replace(/```[\s\S]*?```/g, "")
  return [...new Set(body.match(/#[0-9A-Fa-f]{6}\b/g) ?? [])].flatMap((hex) =>
    literal.has(hex.toLowerCase())
      ? [issue("TEXT_LITERAL_EQUALS_TOKEN", "warning", file, p, `文字里的 ${hex} 等于 Token ${literal.get(hex.toLowerCase())}`, `改为 {${literal.get(hex.toLowerCase())}}，改 Token 时文字会跟着变`)]
      : [],
  )
}

// ---------------------------------------------------------------- whole source

export function contextOf(src: Source, exceptComponent?: string): Context {
  // A class is owned by a component when it is the first class of one of its selectors (btn, tb, seg).
  // Modifier / state classes shared by convention (primary, hover, disabled, sel…) are owned by nobody.
  const roots = new Map<string, string>()
  for (const { data } of src.components) {
    if (data.id === exceptComponent) continue
    for (const r of data.styles?.rules ?? []) {
      // 逗号分组的选择器（.page-tabs-tab, .tabs-tab）每一段的第一个类都算
      for (const part of splitList(r.selector)) {
        const first = /^\.([A-Za-z_][\w-]*)/.exec(part)?.[1]
        if (first && !roots.has(first)) roots.set(first, data.id)
      }
    }
  }
  return {
    tokens: src.tokens?.tokens ?? {},
    baseClasses: new Set((src.styles?.rules ?? []).flatMap((r) => [...classesOf(r.selector)])),
    ownedByOthers: roots,
    vendoredClasses: src.vendoredClasses,
    localVars: new Set(
      [...(src.styles?.rules ?? []), ...src.components.flatMap((c) => c.data.styles?.rules ?? []), ...src.patterns.flatMap((p) => p.data.styles?.rules ?? [])]
        .flatMap((r) => (r.declarations ?? []).filter((d) => d.prop.startsWith("--")).map((d) => d.prop.slice(2)))
        // W14: custom properties the vendored stylesheet defines itself (e.g. the library's own token variables)
        .concat([...(src.vendoredCss ?? "").matchAll(/(?:^|[{;\s])--([\w-]+)\s*:/g)].map((m) => m[1])),
    ),
    system: src.system,
    componentIds: new Map(src.components.map((c) => [c.data.id, c.data])),
    baseRules: src.styles?.rules ?? [],
  }
}

/** Validate a whole source directory (or an already-loaded Source). */
export function validateSource(srcOrDir: string | Source): Result {
  const src = typeof srcOrDir === "string" ? loadSource(srcOrDir) : srcOrDir
  const out: Issue[] = [...src.parseErrors]
  const need: [unknown, string, string][] = [[src.system, "system", "system.json"], [src.tokens, "tokens", "tokens.json"], [src.styles, "styles", "styles/base.json"]]
  for (const [data, kind, file] of need) {
    if (!data) out.push(issue("SCHEMA_INVALID", "error", file, "", `缺少 ${file}`))
    else out.push(...schemaIssues(kind, data, file))
  }
  if (src.guides) out.push(...schemaIssues("guides", src.guides, "guides/index.json"))
  for (const [data, file] of [[src.componentIndex, "components/index.json"], [src.patternIndex, "patterns/index.json"]] as const)
    if (data) out.push(...schemaIssues("index", data, file))
  if (out.some((i) => i.level === "error" && ["system.json", "tokens.json"].includes(i.file))) return finish(out)

  out.push(...tokenIssues(src))
  out.push(...identityIssues(src))
  const ctx = contextOf(src)
  out.push(...styleIssues(src.styles?.rules ?? [], "styles/base.json", "/rules", ctx))
  out.push(...pageStyleIssues(src.styles?.rules ?? []))

  // identities
  const uids = new Map<string, string>()
  const seeUid = (uid: string, where: string) => {
    if (uids.has(uid)) out.push(issue("ID_DUPLICATE", "error", where, "/uid", `uid ${uid} 和 ${uids.get(uid)} 重复`))
    uids.set(uid, where)
  }
  for (const [n, t] of Object.entries(src.tokens?.tokens ?? {})) seeUid(t.uid, `tokens.json#${n}`)
  const ids = new Map<string, string>()
  for (const { file, data } of [...src.components, ...src.patterns]) {
    if (data.uid) seeUid(data.uid, file)
    const [, cat, dirId] = file.split("/")
    if (data.id && data.id !== dirId) out.push(issue("ID_FORMAT", "error", file, "/id", `id ${data.id} 和目录名 ${dirId} 不一致`))
    if (data.category && data.category !== cat) out.push(issue("ID_FORMAT", "error", file, "/category", `category ${data.category} 和分类目录 ${cat} 不一致`))
    const kind = file.startsWith("components/") ? "c" : "p"
    if (ids.has(`${kind}:${data.id}`)) out.push(issue("ID_DUPLICATE", "error", file, "/id", `id ${data.id} 和 ${ids.get(`${kind}:${data.id}`)} 重复`))
    ids.set(`${kind}:${data.id}`, file)
  }

  // indexes
  const indexCheck = (idx: typeof src.componentIndex, list: { file: string; data: { id: string } }[], file: string) => {
    const listed = new Set((idx?.categories ?? []).flatMap((c) => c.items))
    const present = new Set(list.map((x) => x.data.id))
    for (const id of listed) if (!present.has(id)) out.push(issue("INDEX_MISMATCH", "error", file, "/categories", `索引里的 ${id} 没有定义文件`))
    for (const id of present) if (!listed.has(id)) out.push(issue("INDEX_MISMATCH", "error", file, "/categories", `${id} 有定义文件但不在索引里`))
  }
  if (src.components.length || src.componentIndex) indexCheck(src.componentIndex, src.components, "components/index.json")
  if (src.patterns.length || src.patternIndex) indexCheck(src.patternIndex, src.patterns, "patterns/index.json")

  for (const { file, data } of src.components) {
    const r = validateComponent(data, file, contextOf(src, data.id))
    out.push(...r.errors, ...r.warnings)
  }
  for (const { file, data } of src.patterns) {
    const r = validatePattern(data, file, ctx)
    out.push(...r.errors, ...r.warnings)
  }

  // guides and registration texts
  for (const d of src.guides?.docs ?? []) {
    if (!(d.file in src.guideFiles)) out.push(issue("INDEX_MISMATCH", "error", "guides/index.json", "/docs", `文字规范 ${d.file} 不存在`))
    else out.push(...textIssues(`guides/${d.file}`, "", src.guideFiles[d.file], ctx.tokens))
  }
  for (const [k, v] of Object.entries(src.system?.texts ?? {}))
    if (typeof v === "string") out.push(...textIssues("system.json", `/texts/${k}`, v, ctx.tokens))
  return finish(dedupe(out))
}
