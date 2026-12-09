// W14 acceptance: every migrated combination of a Storybook / Tailwind work dir vs the captured v6 render, pixel by pixel
// (2x, threshold 0). v6 side: the combo page's markup in its own stylesheets; migrated side: the template rendered with
// tokens.css + the vendored stylesheet + base styles. Both in the same stage, so only markup and CSS can differ.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { PNG } from "pngjs"
import pixelmatch from "pixelmatch"
import { keyframesCss, loadSource, openBrowser, renderCombo, rulesCss, tokensCss, type When } from "../core/index.ts"
import { parseHtml, serializeHtml, isEl, type Nd } from "./unify.ts"

const slug = (v: string) => String(v).replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "v"

/** The host's markup (preview-only classes / attributes removed) and the page's own stylesheets. */
function v6Combo(file: string) {
  const html = readFileSync(file, "utf8")
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n")
  const find = (nodes: Nd[]): Nd[] | undefined => {
    for (const n of nodes) {
      if (!isEl(n)) continue
      if ((n.attrs.find((a) => a[0] === "class")?.[1] ?? "").split(/\s+/).includes("pv-host")) return n.children
      const hit = find(n.children)
      if (hit) return hit
    }
  }
  const strip = (n: Nd): Nd => (isEl(n) ? { ...n, attrs: n.attrs.filter(([k]) => !k.startsWith("data-pv-")).map(([k, v]) => [k, k === "class" && v ? v.split(/\s+/).filter((c) => !c.startsWith("pv-")).join(" ") : v] as [string, string | null]), children: n.children.map(strip) } : n)
  const body = html.slice(Math.max(0, html.search(/<body[\s>]/))).replace(/<script[\s\S]*?<\/script>/g, "")
  return { css, markup: serializeHtml((find(parseHtml(body)) ?? []).map(strip)) }
}

/** Returns undefined when no headless browser is available. */
export async function compareStorybook(LEGACY: string, SOURCE: string, REPORT: string) {
  const src = loadSource(SOURCE)
  const base = tokensCss(src.tokens!, src.system?.themes) + src.vendoredCss + rulesCss(src.styles?.rules ?? []) + keyframesCss(src.styles?.keyframes)
  mkdirSync(path.join(REPORT, "diff"), { recursive: true })
  const browser: any = await openBrowser()
  if (!browser) return undefined
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 })
  const shot = async (css: string, html: string) => {
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body style="margin:0"><div id="stage" style="display:inline-block;padding:16px">${html}</div></body></html>`)
    await page.evaluate(() => document.fonts.ready)
    return PNG.sync.read(await page.locator("#stage").screenshot({ animations: "disabled" }))
  }
  const ix = JSON.parse(readFileSync(path.join(LEGACY, "data/components/index.json"), "utf8")) as { items: string[] }
  const results: { id: string; key: string; status: string; diff?: number }[] = []
  for (const item of ix.items) {
    const dir = path.dirname(item)
    const pv = JSON.parse(readFileSync(path.join(LEGACY, "data/components", dir, "preview.json"), "utf8")) as { combos: Record<string, string>; states?: { key: string } | null }
    const spec = JSON.parse(readFileSync(path.join(LEGACY, "data/components", item), "utf8")) as { name: string }
    const c = src.components.find((x) => x.data.enName === spec.name)?.data
    if (!c) { results.push({ id: spec.name, key: "*", status: "missing" }); continue }
    for (const [key, file] of Object.entries(pv.combos)) {
      const when: When = Object.fromEntries(key.split("&").filter(Boolean).map((kv) => { const [k, v] = kv.split("="); return [k, slug(v)] }))
      const v6 = v6Combo(path.join(LEGACY, "data/components", dir, file))
      const a = await shot(v6.css, v6.markup)
      const m = await shot(base, renderCombo(c, when, { attrs: false }).html)
      if (a.width !== m.width || a.height !== m.height) { results.push({ id: c.id, key, status: `size ${a.width}x${a.height}→${m.width}x${m.height}` }); continue }
      const out = new PNG({ width: a.width, height: a.height })
      const diff = pixelmatch(a.data, m.data, out.data, a.width, a.height, { threshold: 0 })
      if (diff) writeFileSync(path.join(REPORT, "diff", `${c.id}__${key.replace(/[&=]/g, "_") || "default"}.png`), PNG.sync.write(out))
      results.push({ id: c.id, key: key || "default", status: diff ? "pixels" : "same", ...(diff ? { diff } : {}) })
    }
  }
  await browser.close()
  writeFileSync(path.join(REPORT, "compare.json"), JSON.stringify(results, null, 1))
  const bad = results.filter((r) => r.status !== "same")
  return { components: src.components.length, combos: results.length, same: results.length - bad.length, bad }
}
