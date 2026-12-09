// Usage: bun src/migrate/compareV6.ts <v6/alpha work dir> <migrated source> <v6-baseline.json> <report dir>
import { compareV6 } from "./compare.ts"
const [LEGACY, SOURCE, BASELINE, REPORT] = process.argv.slice(2)
const r = await compareV6(LEGACY, SOURCE, BASELINE, REPORT)
if (!r) { console.log("没有可用的无头浏览器，未做像素对比"); process.exit(0) }
console.log(`组件 ${r.components}，组合 ${r.combos}，逐像素一致 ${r.same}`)
for (const b of r.bad) console.log(`  ✗ ${b.id} ${b.key} ${b.status}${b.diff ? ` ${b.diff}px` : ""}`)
process.exit(r.bad.length ? 1 : 0)
