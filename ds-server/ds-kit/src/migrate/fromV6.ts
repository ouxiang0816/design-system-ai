// Usage: bun src/migrate/fromV6.ts <prototype source | -> <v6/alpha work dir> <out source>
import { migrateV6 } from "./v6.ts"
const [PROTO, LEGACY, OUT] = process.argv.slice(2)
if (!PROTO || !LEGACY || !OUT) {
  console.error("usage: bun src/migrate/fromV6.ts <prototype source | -> <v6/alpha work dir> <out source>")
  process.exit(2)
}
const r = migrateV6(LEGACY, OUT, PROTO === "-" ? undefined : PROTO) as { components: number; baseRules: number; literalsKept: number; tokensAdded: string[]; exceptions: unknown[] }
console.log(JSON.stringify({ components: r.components, baseRules: r.baseRules, literalsKept: r.literalsKept, tokensAdded: r.tokensAdded.length, exceptions: r.exceptions.length }, null, 1))
