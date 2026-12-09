// Token resolution, reference checks and CSS output for octo-tokens/2.
import type { Token, Tokens, TokenValue } from "./types.ts"

export const REF = /^\{([a-z][a-z0-9-]*)\}$/
export const refOf = (v: unknown) => (typeof v === "string" ? REF.exec(v)?.[1] : undefined)

/** Every token name referenced by a value (scalar or typography members). */
export function refsIn(v: TokenValue): string[] {
  if (typeof v === "string") return refOf(v) ? [refOf(v)!] : []
  return Object.values(v).flatMap((x) => (refOf(x) ? [refOf(x)!] : []))
}

/** Follow references to a literal value. Returns undefined for missing refs or cycles. */
export function resolve(tokens: Record<string, Token>, name: string, seen: string[] = []): TokenValue | undefined {
  const t = tokens[name]
  if (!t || seen.includes(name)) return undefined
  const v = t.$value
  if (typeof v === "string") {
    const r = refOf(v)
    return r ? resolve(tokens, r, [...seen, name]) : v
  }
  const out: Record<string, string> = {}
  for (const [k, x] of Object.entries(v)) {
    const r = refOf(x)
    const val = r ? resolve(tokens, r, [...seen, name]) : x
    if (val === undefined || typeof val !== "string") return undefined
    out[k] = val
  }
  return out as TokenValue
}

/** Reference cycles as name chains, e.g. ["a", "b", "a"]. */
export function cycles(tokens: Record<string, Token>): string[][] {
  const found: string[][] = []
  const state: Record<string, 0 | 1 | 2> = {}
  const visit = (n: string, path: string[]) => {
    if (state[n] === 2 || !tokens[n]) return
    if (state[n] === 1) { found.push([...path.slice(path.indexOf(n)), n]); return }
    state[n] = 1
    for (const r of refsIn(tokens[n].$value)) visit(r, [...path, n])
    state[n] = 2
  }
  for (const n of Object.keys(tokens)) visit(n, [])
  return found
}

const cssValue = (v: TokenValue): string[] =>
  typeof v === "string" ? [v.replace(REF, "var(--$1)")] : []

/** :root variables (references kept as var()), typography tokens expand to -font-size / -line-height members. */
/**
 * 文字样式（字号 + 行高 + 字重）：字号组（category typography）里的尺寸 Token 除了行高 / 字重都算字号；
 * 行高按常见命名配对（font-line-height-x / x-line-height / line-height-x / leading-x）；字重只认 <字号>-font-weight。
 * 网站数据和校验共用这一条规则，命名不同的规范（GTS：font-size-small；ICT：text-sm）都能认出来。
 */
export type TextStyle = { name: string; lineHeight?: string; fontWeight?: string }
export function textStylesOf(doc: Tokens, group?: string): TextStyle[] {
  const typoGroups = new Set(doc.groups.filter((g) => g.category === "typography" && (!group || g.id === group)).map((g) => g.id))
  const all = doc.tokens
  return Object.entries(all)
    .filter(([n, t]) => typoGroups.has(t.group) && t.$type === "dimension" && !/line-height|leading/.test(n))
    .map(([n]) => {
      const sfx = /^font-size-(.+)$/.exec(n)?.[1] ?? n.replace(/^(text|font|fs)-/, "")
      const lineHeight = [`font-line-height-${sfx}`, `${n}-line-height`, `line-height-${sfx}`, `leading-${sfx}`].find((x) => all[x])
      // 字重只认明确配对的名字：font-weight-normal 这类是字重档位，不是「normal 字号的字重」
      const fontWeight = [`${n}-font-weight`].find((x) => all[x])
      return { name: n, ...(lineHeight ? { lineHeight } : {}), ...(fontWeight ? { fontWeight } : {}) }
    })
}

export function tokensCss(doc: Tokens, themes: string[] = ["light"]): string {
  const line = (name: string, v: TokenValue) =>
    typeof v === "string"
      ? [`  --${name}: ${cssValue(v)[0]};`]
      : Object.entries(v).map(([k, x]) => `  --${name}-${k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}: ${String(x).replace(REF, "var(--$1)")};`)
  const root = Object.entries(doc.tokens).flatMap(([n, t]) => line(n, t.$value))
  const modes = themes.slice(1).map((theme) => {
    const body = Object.entries(doc.tokens).flatMap(([n, t]) => (t.modes?.[theme] ? line(n, t.modes[theme]) : []))
    return body.length ? `[data-theme="${theme}"]{\n${body.join("\n")}\n}\n` : ""
  })
  return `:root{\n${root.join("\n")}\n}\n${modes.join("")}`
}
