// JSON Schema validation (draft 2020-12) for every standard format.
import Ajv2020 from "ajv/dist/2020.js"
import addFormats from "ajv-formats"
import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import type { Issue } from "./types.ts"

import { SCHEMA_DIR } from "./paths.ts"
export { SCHEMA_DIR }

/** $schema value in a data file -> schema id */
export const FORMATS: Record<string, string> = {
  "octo-design-system/1": "system",
  "octo-tokens/2": "tokens",
  "octo-component/1": "component",
  "octo-pattern/1": "pattern",
  "octo-guides/1": "guides",
  "octo-styles/1": "styles",
  "octo-index/1": "index",
  "octo-ds-draft/1": "draft",
  "octo-ds-pointer/1": "pointer",
  "octo-ds-release/1": "release",
  "octo-ds-bindings/1": "bindings",
  "octo-ds-registry/1": "registry",
  "octo-dsimport/1": "dsimport",
}

const ajv = new Ajv2020({ allErrors: true, strict: false })
addFormats(ajv)
for (const f of readdirSync(SCHEMA_DIR).filter((f) => f.endsWith(".schema.json"))) {
  ajv.addSchema(JSON.parse(readFileSync(path.join(SCHEMA_DIR, f), "utf8")))
}

/** Validate data against a format; returns SCHEMA_INVALID issues (one per failing location). */
export function schemaIssues(kind: string, data: unknown, file: string): Issue[] {
  const validate = ajv.getSchema(`octo-ds://${kind}`)
  if (!validate) return [{ code: "SCHEMA_INVALID", level: "error", file, path: "", message: `未知格式：${kind}` }]
  if (validate(data)) return []
  // oneOf failures report every branch; keep the most specific message per path
  const byPath = new Map<string, string>()
  for (const e of validate.errors ?? []) {
    const msg =
      e.keyword === "required" ? `缺少字段 ${(e.params as { missingProperty: string }).missingProperty}`
      : e.keyword === "additionalProperties" ? `不认识的字段 ${(e.params as { additionalProperty: string }).additionalProperty}`
      : e.keyword === "const" ? `必须是 ${JSON.stringify((e.params as { allowedValue: unknown }).allowedValue)}`
      : e.keyword === "enum" ? `只能是 ${((e.params as { allowedValues: unknown[] }).allowedValues).join(" / ")}`
      : e.keyword === "pattern" ? `格式不对（应匹配 ${(e.params as { pattern: string }).pattern}）`
      : e.message ?? e.keyword
    if (!byPath.has(e.instancePath) || e.keyword !== "oneOf") byPath.set(e.instancePath, msg)
  }
  return [...byPath].map(([p, message]) => ({ code: "SCHEMA_INVALID", level: "error" as const, file, path: p, message }))
}
