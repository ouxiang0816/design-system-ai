// Load a design system source directory into memory.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import type { Component, Guides, IndexFile, Issue, Pattern, Source, Styles, System, Tokens } from "./types.ts"
import { classesOf, cssClassesOf } from "./css.ts"

function readJson<T>(dir: string, rel: string, errors: Issue[]): T | undefined {
  const p = path.join(dir, rel)
  if (!existsSync(p)) return undefined
  try {
    return JSON.parse(readFileSync(p, "utf8")) as T
  } catch (e) {
    errors.push({ code: "SCHEMA_INVALID", level: "error", file: rel, path: "", message: `不是合法 JSON：${(e as Error).message}` })
    return undefined
  }
}

function defs<T>(dir: string, sub: string, file: string, errors: Issue[]) {
  const root = path.join(dir, sub)
  if (!existsSync(root)) return []
  return readdirSync(root)
    .filter((c) => statSync(path.join(root, c)).isDirectory())
    .flatMap((cat) =>
      readdirSync(path.join(root, cat))
        .filter((id) => existsSync(path.join(root, cat, id, file)))
        .flatMap((id) => {
          const rel = `${sub}/${cat}/${id}/${file}`
          const data = readJson<T>(dir, rel, errors)
          return data ? [{ file: rel, data }] : []
        }),
    )
}

export function loadSource(dir: string): Source {
  const parseErrors: Issue[] = []
  const system = readJson<System>(dir, "system.json", parseErrors)
  const guides = readJson<Guides>(dir, "guides/index.json", parseErrors)
  const guideFiles: Record<string, string> = {}
  for (const d of guides?.docs ?? []) {
    const p = path.join(dir, "guides", d.file)
    if (existsSync(p)) guideFiles[d.file] = readFileSync(p, "utf8")
  }
  const vendoredCss = (system?.assets?.vendoredCss ?? []).map((f) => path.join(dir, "assets", f)).filter((p) => existsSync(p)).map((p) => readFileSync(p, "utf8")).join("\n")
  const vendoredClasses = cssClassesOf(vendoredCss)
  return {
    dir,
    system,
    tokens: readJson<Tokens>(dir, "tokens.json", parseErrors),
    styles: readJson<Styles>(dir, "styles/base.json", parseErrors),
    guides,
    guideFiles,
    componentIndex: readJson<IndexFile>(dir, "components/index.json", parseErrors),
    patternIndex: readJson<IndexFile>(dir, "patterns/index.json", parseErrors),
    components: defs<Component>(dir, "components", "component.json", parseErrors),
    patterns: defs<Pattern>(dir, "patterns", "pattern.json", parseErrors),
    vendoredClasses,
    vendoredCss,
    parseErrors,
  }
}
