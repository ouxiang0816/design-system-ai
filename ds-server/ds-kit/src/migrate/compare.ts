// W4 acceptance: every migrated combination vs the v6 render, pixel by pixel (2x, threshold 0).
// compareV6(): every migrated combination vs the v6 render; CLI: ds-kit compare-v6 / bun src/migrate/compareV6.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { PNG } from "pngjs"
import pixelmatch from "pixelmatch"
import { keyframesCss, loadSource, openBrowser, renderCombo, rulesCss, tokensCss, type When } from "../core/index.ts"

/** Returns undefined when no headless browser is available. */
export async function compareV6(LEGACY: string, SOURCE: string, BASELINE: string, REPORT: string) {
const src = loadSource(SOURCE)
const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as Record<string, { key: string; when: When; v6: string }[]>
const v6Css = readFileSync(path.join(LEGACY, "data/token.css"), "utf8") + readFileSync(path.join(LEGACY, "data/preview.css"), "utf8")
const base = tokensCss(src.tokens!, src.system?.themes) + rulesCss(src.styles?.rules ?? []) + keyframesCss(src.styles?.keyframes)
mkdirSync(path.join(REPORT, "diff"), { recursive: true })

const browser: any = await openBrowser()
if (!browser) return undefined
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 })
const shot = async (css: string, html: string) => {
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div id="stage" style="display:inline-block;padding:16px">${html}</div></body></html>`)
  await page.evaluate(() => document.fonts.ready)
  return PNG.sync.read(await page.locator("#stage").screenshot({ animations: "disabled" }))
}
const results: { id: string; key: string; status: string; diff?: number }[] = []
for (const { data: c } of src.components) {
  const css = base + rulesCss(c.styles.rules)
  for (const b of baseline[c.id] ?? []) {
    const a = await shot(v6Css, b.v6)
    const m = await shot(css, renderCombo(c, b.when).html)
    if (a.width !== m.width || a.height !== m.height) { results.push({ id: c.id, key: b.key, status: `size ${a.width}x${a.height}→${m.width}x${m.height}` }); continue }
    const out = new PNG({ width: a.width, height: a.height })
    const diff = pixelmatch(a.data, m.data, out.data, a.width, a.height, { threshold: 0 })
    if (diff) writeFileSync(path.join(REPORT, "diff", `${c.id}__${b.key.replace(/[&=]/g, "_")}.png`), PNG.sync.write(out))
    results.push({ id: c.id, key: b.key, status: diff ? "pixels" : "same", ...(diff ? { diff } : {}) })
  }
}
await browser.close()
writeFileSync(path.join(REPORT, "compare.json"), JSON.stringify(results, null, 1))
const bad = results.filter((r) => r.status !== "same")
return { components: src.components.length, combos: results.length, same: results.length - bad.length, bad }
}
