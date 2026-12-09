// Writing build output and release manifests. Writes are atomic per file (unique tmp name + rename) and incremental:
// files whose bytes are unchanged are not touched, so a preview rebuild only rewrites what an edit changed.
import { createHash, randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { KIT_VERSION } from "../core/version.ts"
import { FORMATS } from "../core/schemas.ts"
import type { BuildStats } from "./build.ts"

export type WriteReport = { written: string[]; unchanged: number; removed: string[] }

function walk(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).sort().flatMap((n) => {
    const p = path.join(dir, n)
    return statSync(p).isDirectory() ? walk(p, base) : [path.relative(base, p).split(path.sep).join("/")]
  })
}

/** Write a build into `dir`. `prune` removes files the build no longer produces (off for --only partial builds). */
export function writeTree(dir: string, files: Map<string, string>, opts: { prune?: boolean } = {}): WriteReport {
  const report: WriteReport = { written: [], unchanged: 0, removed: [] }
  for (const [rel, content] of files) {
    const p = path.join(dir, rel)
    if (existsSync(p) && readFileSync(p, "utf8") === content) { report.unchanged++; continue }
    mkdirSync(path.dirname(p), { recursive: true })
    const tmp = `${p}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`
    writeFileSync(tmp, content)
    renameSync(tmp, p)
    report.written.push(rel)
  }
  if (opts.prune) {
    for (const rel of walk(dir)) {
      if (files.has(rel) || rel === "release.json") continue
      rmSync(path.join(dir, rel))
      report.removed.push(rel)
    }
    pruneEmptyDirs(dir)
  }
  return report
}

function pruneEmptyDirs(dir: string) {
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n)
    if (!statSync(p).isDirectory()) continue
    pruneEmptyDirs(p)
    if (!readdirSync(p).length) rmSync(p, { recursive: true })
  }
}

/** sha256 over the source directory: sorted relative paths + bytes. Same source => same hash on any machine. */
export function sourceHash(sourceDir: string): string {
  const h = createHash("sha256")
  for (const rel of walk(sourceDir)) {
    if (rel.split("/").some((s) => s.startsWith("."))) continue
    h.update(rel).update("\0").update(readFileSync(path.join(sourceDir, rel))).update("\0")
  }
  return `sha256:${h.digest("hex")}`
}

/** sha256 over a build's content, for "two builds are identical" checks. */
export function buildHash(files: Map<string, string>): string {
  const h = createHash("sha256")
  for (const [rel, c] of files) h.update(rel).update("\0").update(c).update("\0")
  return `sha256:${h.digest("hex")}`
}

export type ReleaseInput = {
  systemId: string; releaseId: string; version: string; note: string; publishedAt: string; publishedBy?: string
  sourceHash: string; stats: BuildStats; checks: { ok: boolean; [k: string]: unknown }; changes?: unknown[]
}

/** release.json (octo-ds-release/1). The only place a timestamp is written. */
export function releaseManifest(r: ReleaseInput) {
  return {
    $schema: "octo-ds-release/1", systemId: r.systemId, releaseId: r.releaseId, version: r.version, note: r.note,
    publishedAt: r.publishedAt, ...(r.publishedBy ? { publishedBy: r.publishedBy } : {}), sourceHash: r.sourceHash,
    builder: { name: "octo-ds-kit", version: KIT_VERSION },
    schemas: Object.fromEntries(Object.entries(FORMATS).sort()),
    ...(r.changes ? { changes: r.changes } : {}), checks: r.checks, stats: r.stats,
  }
}
