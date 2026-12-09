// Field-level differences between two values, used to review a pending proposal (before → after).
// Moved here from Octo desktop (design-system-store.ts) so the back office, the CLI and any host share one implementation.

export type FieldChange = { path: string; before: unknown; after: unknown }

/** Field-level differences between two values (paths like styles.rules.1.declarations.0.value), at most `max`. */
export function diffPaths(a: unknown, b: unknown, max = 30, base = ""): FieldChange[] {
  const out: FieldChange[] = []
  const walk = (x: unknown, y: unknown, p: string) => {
    if (out.length >= max || JSON.stringify(x) === JSON.stringify(y)) return
    if (x && y && typeof x === "object" && typeof y === "object" && Array.isArray(x) === Array.isArray(y)) {
      for (const k of [...new Set([...Object.keys(x as object), ...Object.keys(y as object)])])
        walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], p ? `${p}.${k}` : k)
      return
    }
    const clip = (v: unknown) => (v === undefined ? undefined : typeof v === "string" ? (v.length > 300 ? v.slice(0, 300) + "…" : v) : JSON.stringify(v).length > 300 ? JSON.stringify(v).slice(0, 300) + "…" : v)
    out.push({ path: p || "（整体）", before: clip(x), after: clip(y) })
  }
  walk(a, b, base)
  return out
}
