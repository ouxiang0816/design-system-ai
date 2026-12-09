// Style value rules (spec §12 "允许的样式值") and selector helpers.

export const VAR = /var\(--([a-zA-Z0-9-]+)\)/g
export const varsIn = (v: string) => [...v.matchAll(VAR)].map((m) => m[1])

export const classesOf = (selector: string) => new Set([...selector.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]))

/** Classes in a compiled stylesheet's selectors, CSS escapes resolved (Tailwind: `.text-\[length\:var\(--x\)\]`). */
export function cssClassesOf(css: string): Set<string> {
  const out = new Set<string>()
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "")
  for (const sel of clean.matchAll(/([^{}]+)\{/g)) {
    if (/^\s*@/.test(sel[1])) continue
    for (const m of sel[1].matchAll(/\.((?:\\[0-9a-fA-F]{1,6}\s?|\\.|[A-Za-z0-9_-])+)/g))
      out.add(m[1].replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_x, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/\\(.)/g, "$1"))
  }
  return out
}

/** Classes used in an HTML fragment. */
export const classesInHtml = (html: string) =>
  new Set([...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/).filter(Boolean).map(unescapeAttr)))
const unescapeAttr = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")

const COLOR_WORDS =
  /(?<![\w-])(red|blue|green|black|white|gray|grey|yellow|orange|purple|pink|brown|navy|teal|cyan|magenta|silver|gold|maroon|olive|lime|aqua|fuchsia)(?![\w-])/i
const COLOR_FN = /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\s*\(/i
// 时长（1s、200ms）不是尺寸，不算写死的数值；em / ch / ex 跟着文字大小走（「至少 2 个字宽」），也不是设计 Token 能表达的固定尺寸
const UNIT = /(?<![\w-])-?\d*\.?\d+(px|rem|vh|vw|vmin|vmax|pt|pc|cm|mm|in)\b/gi

/** Every var() with a fallback, nested ones included: `var(--a, #fff)` -> { name: "a", fallback: "#fff" }. */
export function fallbacksIn(value: string): { name: string; fallback: string }[] {
  const out: { name: string; fallback: string }[] = []
  for (const m of value.matchAll(/var\(\s*--([a-zA-Z0-9_-]+)\s*,/g)) {
    let depth = 1, i = m.index! + m[0].length
    const start = i
    for (; i < value.length && depth > 0; i++) depth += value[i] === "(" ? 1 : value[i] === ")" ? -1 : 0
    out.push({ name: m[1], fallback: value.slice(start, i - 1).trim() })
  }
  return out
}
/** The value with every var(...) removed, fallbacks included (whether a fallback applies is checked by the caller). */
const withoutVars = (value: string) => {
  let out = "", i = 0
  for (const m of value.matchAll(/var\(/g)) {
    if (m.index! < i) continue
    out += value.slice(i, m.index)
    let depth = 1, j = m.index! + 4
    for (; j < value.length && depth > 0; j++) depth += value[j] === "(" ? 1 : value[j] === ")" ? -1 : 0
    i = j
  }
  return out + value.slice(i)
}

/** Classify a literal in a style value after removing var() references (with their fallbacks: see fallbacksIn). */
export function literalIn(value: string): { kind: "color" | "size"; match: string } | undefined {
  const rest = withoutVars(value)
  const c = COLOR_FN.exec(rest) ?? COLOR_WORDS.exec(rest)
  if (c) return { kind: "color", match: c[0] }
  // zero is not a design value (0px stays written with its unit where calc() needs it)
  const u = [...rest.matchAll(UNIT)].find((m) => Number.parseFloat(m[0]) !== 0)
  if (u) return { kind: "size", match: u[0] }
  return undefined
}
