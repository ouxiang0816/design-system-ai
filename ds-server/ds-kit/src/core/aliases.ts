// W11 rename protection: old token names and component class names keep working until a later major version.
// Old pages (old sessions) keep rendering because the style files always carry the aliases; new pages are told to use the new names.
import type { Component, StyleRule, Tokens } from "./types.ts"

const SEMVER = /^(\d+)\.(\d+)\.(\d+)/
const num = (v: string) => (SEMVER.exec(v) ?? ["", "0", "0", "0"]).slice(1).map(Number)
/** a < b ? negative : a > b ? positive : 0 (pre-release suffixes ignored) */
export function cmpVersion(a: string, b: string) {
  const x = num(a), y = num(b)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}
/** An alias is kept in every version below `until`. */
export const aliasLive = (until: string, version: string) => cmpVersion(version, until) < 0
/** `until` for a rename made now: the next major keeps the old name, the one after drops it. */
export const aliasUntil = (lastPublished?: string) => `${(lastPublished ? num(lastPublished)[0] : 0) + 2}.0.0`

const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())

/** Live token aliases (old -> new), following chains (a renamed twice) to a token that exists. */
export function tokenAliases(doc: Tokens, version: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [old, a] of Object.entries(doc.aliases ?? {})) {
    if (!aliasLive(a.until, version) || doc.tokens[old]) continue
    let to = a.to
    for (let i = 0; i < 10 && !doc.tokens[to] && doc.aliases?.[to]; i++) to = doc.aliases[to].to
    if (doc.tokens[to]) out[old] = to
  }
  return out
}

/** `--old: var(--new)` lines (object tokens: one per sub-variable). */
export function tokenAliasesCss(doc: Tokens, version: string) {
  const lines = Object.entries(tokenAliases(doc, version)).flatMap(([old, to]) => {
    const v = doc.tokens[to].$value
    return typeof v === "string" ? [`  --${old}: var(--${to});`] : Object.keys(v).map((k) => `  --${old}-${kebab(k)}: var(--${to}-${kebab(k)});`)
  })
  return lines.length ? `/* 改名后保留的旧名，新页面请用新名 */\n:root{\n${lines.join("\n")}\n}\n` : ""
}

/** Live class aliases of a component (old -> new). */
export const classAliases = (c: Component, version: string): Record<string, string> =>
  Object.fromEntries((c.aliases ?? []).filter((a) => aliasLive(a.until, version)).map((a) => [a.from, a.to]))

const classRe = (c: string, flags = "") => new RegExp(`\\.${c.replace(/[-]/g, "\\-")}(?![\\w-])`, flags)

/** Every selector that uses a renamed class also matches the old class. */
export function aliasRules(rules: StyleRule[], map: Record<string, string>): StyleRule[] {
  const pairs = Object.entries(map)
  if (!pairs.length) return rules
  return rules.map((r) => {
    const parts = r.selector.split(",").map((s) => s.trim())
    const extra = parts.flatMap((s) => {
      let out = s
      for (const [old, to] of pairs) out = out.replace(classRe(to, "g"), `.${old}`)
      return out !== s ? [out] : []
    })
    return extra.length ? { ...r, selector: [...parts, ...extra].join(",") } : r
  })
}

/** Rename a class token inside selectors (styles), class attributes / mustache text (template) and data values. */
export function renameClassIn<T>(value: T, from: string, to: string): T {
  const re = new RegExp(`(^|[\\s."'])${from.replace(/[-]/g, "\\-")}(?![\\w-])`, "g")
  return JSON.parse(JSON.stringify(value), (_k, v) => (typeof v === "string" ? v.replace(re, `$1${to}`) : v)) as T
}
