// Combination expansion for octo-component/1: props × states − exclude, data merged in the standard order.
import type { Component, When } from "./types.ts"
import { render } from "./tpl.ts"

export type Combo = { key: string; when: When; labels: string[]; data: Record<string, unknown>; html: string }

/** Canonical combo key: props in declared order, state last. */
export const comboKey = (c: Component, when: When) =>
  [...c.props.map((p) => p.key), c.states.key].map((k) => `${k}=${when[k]}`).join("&")

const matches = (when: When, cond: When) => Object.entries(cond).every(([k, v]) => when[k] === v)

function merge(target: Record<string, unknown>, part?: Record<string, unknown>) {
  for (const [k, v] of Object.entries(part ?? {})) {
    if (k.startsWith("_")) continue
    if (v === null) delete target[k]
    else target[k] = v
  }
  return target
}

/** All combinations with their merged data (no rendering). */
export function expand(c: Component): Omit<Combo, "html">[] {
  const axes: { key: string; values: { value: string; label: string }[] }[] = [...c.props, { key: c.states.key, values: c.states.values }]
  let rows: { when: When; labels: string[] }[] = [{ when: {}, labels: [] }]
  for (const axis of axes) {
    rows = rows.flatMap((r) => axis.values.map((v) => ({ when: { ...r.when, [axis.key]: v.value }, labels: [...r.labels, v.label] })))
  }
  return rows
    .filter((r) => !(c.exclude ?? []).some((e) => matches(r.when, e.when)))
    .map((r) => {
      const state = r.when[c.states.key]
      const data = merge({}, c.data)
      for (const p of c.props) merge(data, c.propData[p.key]?.[r.when[p.key]])
      merge(data, c.stateData[state])
      for (const o of c.overrides ?? []) if (matches(r.when, o.when)) merge(data, o.data)
      data.slot = Object.fromEntries((c.slots ?? []).map((s) => [s.key, s.default ?? ""]))
      if (c.collection) {
        const col = c.collection
        const selectNow = (col.selectOn ?? []).includes(state) || data.selectTarget === true
        const selected = selectNow ? col.stateTarget : col.selectedIndex
        const stateCls = selectNow ? "" : ((data.stateClasses as Record<string, string> | undefined)?.[state] ?? "")
        data[col.name] = col.items.map((it, i) => ({
          ...it,
          cls: [data.itemClass, i === selected ? data.selectedClass : "", i === col.stateTarget ? stateCls : ""].filter(Boolean).join(" "),
        }))
      }
      return { key: comboKey(c, r.when), when: r.when, labels: r.labels, data }
    })
}

/** Expand and render every combination. Throws TemplateError on template syntax errors. */
export const combos = (c: Component): Combo[] => expand(c).map((x) => ({ ...x, html: render(c.template, x.data) }))
