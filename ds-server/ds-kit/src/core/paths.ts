// Locate the kit's data folders (schema/, templates/) from this module's URL — works from source (Bun / Node),
// from the single-file bundle (dist/ds-kit.mjs or a Skill's scripts/kit/ds-kit.mjs), and inside Electron.
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

function findRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 6; i++) {
    if (existsSync(path.join(dir, "schema", "component.schema.json"))) return dir
    dir = path.dirname(dir)
  }
  throw new Error("找不到工具包的 schema/ 目录")
}
export const KIT_ROOT = process.env.DS_KIT_ROOT ?? findRoot()
export const SCHEMA_DIR = path.join(KIT_ROOT, "schema")
export const TEMPLATES_DIR = path.join(KIT_ROOT, "templates")
