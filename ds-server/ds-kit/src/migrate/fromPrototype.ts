// Usage: bun src/migrate/fromPrototype.ts <prototype source dir> <v6/alpha work dir> <out source dir>
import { migratePrototype } from "./prototype.ts"
const [PROTO, LEGACY, OUT] = process.argv.slice(2)
if (!PROTO || !LEGACY || !OUT) {
  console.error("usage: bun src/migrate/fromPrototype.ts <prototype source> <legacy work dir> <out source>")
  process.exit(2)
}
console.log(JSON.stringify(migratePrototype(PROTO, LEGACY, OUT), null, 2))
