// Import packages (spec §10, octo-dsimport/1): the only hand-over between a converter Skill and the back office.
// <id>.dsimport/{manifest.json, source/, 导入报告.md, trace/?} — a folder or a zip with the same layout.
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import type { Issue, Result } from "../core/types.ts"
import { loadSource } from "../core/io.ts"
import { schemaIssues } from "../core/schemas.ts"
import { validateSource } from "../core/validate.ts"
import { KIT_VERSION } from "../core/version.ts"
import { sourceHash } from "../build/write.ts"

export const PACKAGE_FORMAT = "octo-dsimport/1"
export const REPORT_FILE = "导入报告.md"
/** Problems that make a package unusable: structure, references, identities. Paradigm / render problems are imported and marked needsFix. */
export const REJECT_CODES = new Set(["SCHEMA_INVALID", "ID_DUPLICATE", "ID_FORMAT", "REF_TOKEN_MISSING", "REF_CYCLE", "REF_TYPE", "REF_COMPONENT_MISSING", "REF_PROP_VALUE", "INDEX_MISMATCH"])

export type Manifest = {
  format: typeof PACKAGE_FORMAT
  system: { id: string; name: string }
  converter: { name: string; version: string }
  kit: string
  sourceSpec: { name: string; version?: string; via: string }
  createdAt: string
  contentHash: string
  components: string[]
  patterns: string[]
  selfCheck: { ok: boolean; errors: number; needsFix: string[] }
}

/** sha256 over source/ (sorted paths + bytes), first 16 hex digits. */
export const contentHash = (sourceDir: string) => `sha256:${sourceHash(sourceDir).slice(7, 23)}`

const itemsOf = (sourceDir: string, sub: "components" | "patterns") => {
  const s = loadSource(sourceDir)
  return (sub === "components" ? s.components : s.patterns).map((x) => `${x.data.category}/${x.data.id}`).sort()
}

/** Group errors by the uid of the item they belong to (component / pattern uid, otherwise the file). */
export function needsFixOf(sourceDir: string, errors: Issue[]): Record<string, Issue[]> {
  const out: Record<string, Issue[]> = {}
  const uidOf = (file: string) => {
    if (!/^(components|patterns)\//.test(file)) return file || "source"
    try { return JSON.parse(readFileSync(path.join(sourceDir, file), "utf8")).uid ?? file } catch { return file }
  }
  for (const e of errors) (out[uidOf(e.file)] ??= []).push(e)
  return out
}

export type PackOptions = {
  converter: { name: string; version: string }
  sourceSpec: { name: string; version?: string; via: string }
  /** folder archived as trace/ (plan, provenance, inventory, step records) */
  trace?: string
  /** migration report (from migrateV6) used for the 自动处理 / 推断待审核 sections */
  migrateReport?: { tokensAdded?: string[]; literalsKept?: number; exceptions?: { component: string; kind: string; detail: string }[] }
  createdAt?: string
}

/** Write <out>/ as an import package from a source folder. Overwrites <out>. */
export function writePackage(sourceDir: string, out: string, opts: PackOptions) {
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  cpSync(sourceDir, path.join(out, "source"), { recursive: true })
  if (opts.trace && existsSync(opts.trace)) cpSync(opts.trace, path.join(out, "trace"), { recursive: true })
  const src = path.join(out, "source")
  const sys = JSON.parse(readFileSync(path.join(src, "system.json"), "utf8"))
  const v = validateSource(src)
  const needsFix = needsFixOf(src, v.errors)
  const manifest: Manifest = {
    format: PACKAGE_FORMAT,
    system: { id: sys.id, name: sys.name },
    converter: opts.converter,
    kit: KIT_VERSION,
    sourceSpec: opts.sourceSpec,
    createdAt: opts.createdAt ?? new Date().toISOString(),
    contentHash: contentHash(src),
    components: itemsOf(src, "components"),
    patterns: itemsOf(src, "patterns"),
    selfCheck: { ok: v.ok, errors: v.errors.length, needsFix: Object.keys(needsFix) },
  }
  writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n")
  writeFileSync(path.join(out, REPORT_FILE), reportOf(manifest, v, opts))
  return { manifest, result: v }
}

function reportOf(m: Manifest, v: Result, opts: PackOptions) {
  const r = opts.migrateReport
  const byKind = (k: string) => (r?.exceptions ?? []).filter((e) => e.kind === k)
  const waived = v.warnings.filter((w) => w.message.includes("已豁免"))
  const others = v.warnings.filter((w) => !w.message.includes("已豁免"))
  const line = (i: Issue) => `- \`${i.file}\` ${i.code}：${i.message}`
  return [
    "# 导入报告", "",
    `设计系统：${m.system.name}（\`${m.system.id}\`）· 转化：${m.converter.name} ${m.converter.version} · 工具包 ${m.kit} · 生成时间：${m.createdAt}`, "",
    `源规范：${m.sourceSpec.name}${m.sourceSpec.version ? ` ${m.sourceSpec.version}` : ""}（${m.sourceSpec.via}）`, "",
    "## 组件与 Pattern", "",
    `组件 ${m.components.length} 个、Pattern ${m.patterns.length} 个。`, "",
    ...m.components.map((c) => `- ${c}`), ...m.patterns.map((p) => `- Pattern：${p}`), "",
    "## 自动处理", "",
    ...(r ? [
      `- 源规范里写死的尺寸原样保留：${r.literalsKept ?? 0} 处（不转成 Token，也不补造 Token）`,
      ...byKind("加外层").map((e) => `- ${e.component}：${e.detail}`),
      ...byKind("去掉无效类").map((e) => `- ${e.component}：${e.detail}`),
      ...byKind("组合排除").map((e) => `- ${e.component}：${e.detail}`),
    ] : ["- 无"]), "",
    "## 推断待审核", "",
    ...(waived.length || others.length ? [...waived.map(line), ...others.map(line)] : ["- 无"]), "",
    "## 处理不了的", "",
    ...(v.errors.length || byKind("组合未迁移").length
      ? [...v.errors.map(line), ...byKind("组合未迁移").map((e) => `- ${e.component}：${e.detail}`)]
      : ["- 无"]), "",
  ].join("\n")
}

/** Open a package folder or zip; zips are extracted to a temp folder (call cleanup when done). */
export function openPackage(p: string): { dir: string; cleanup: () => void } {
  if (statSync(p).isDirectory()) return { dir: p, cleanup: () => {} }
  const tmp = mkdtempSync(path.join(os.tmpdir(), "dskit-pkg-"))
  const r = spawnSync("unzip", ["-q", "-o", p, "-d", tmp], { encoding: "utf8" })
  if (r.status !== 0) { rmSync(tmp, { recursive: true, force: true }); throw new Error(`解压失败：${r.stderr || r.error?.message}`) }
  // a zip may wrap everything in one top folder (gts.dsimport/…)
  const entries = readdirSync(tmp).filter((x) => !x.startsWith("__MACOSX"))
  const dir = !existsSync(path.join(tmp, "manifest.json")) && entries.length === 1 ? path.join(tmp, entries[0]) : tmp
  return { dir, cleanup: () => rmSync(tmp, { recursive: true, force: true }) }
}

export type PackageCheck = { ok: boolean; manifest?: Manifest; rejected: Issue[]; validation?: Result }

/** The back office's checks (spec §10): any rejection means nothing is written. */
export function checkPackage(dir: string): PackageCheck {
  const rej = (code: string, message: string, file = "manifest.json", p = ""): PackageCheck => ({ ok: false, rejected: [{ code, level: "error", file, path: p, message }] })
  const mf = path.join(dir, "manifest.json")
  if (!existsSync(mf)) return rej("IMPORT_MANIFEST", "包里没有 manifest.json")
  let m: Manifest
  try { m = JSON.parse(readFileSync(mf, "utf8")) } catch { return rej("IMPORT_MANIFEST", "manifest.json 不是合法 JSON") }
  if (m.format !== PACKAGE_FORMAT) return rej("IMPORT_FORMAT", `不支持的格式版本 ${m.format ?? "（缺失）"}，支持：${PACKAGE_FORMAT}`, "manifest.json", "/format")
  const schema = schemaIssues("dsimport", m, "manifest.json")
  if (schema.length) return { ok: false, manifest: m, rejected: schema.map((i) => ({ ...i, code: "IMPORT_MANIFEST" })) }
  if (m.kit.split(".")[0] !== KIT_VERSION.split(".")[0]) return rej("IMPORT_KIT_VERSION", `包由工具包 ${m.kit} 生成，后台是 ${KIT_VERSION}，主版本不同`, "manifest.json", "/kit")
  const src = path.join(dir, "source")
  if (!existsSync(path.join(src, "system.json"))) return rej("IMPORT_MANIFEST", "包里没有 source/system.json", "source/system.json")
  if (!existsSync(path.join(dir, REPORT_FILE))) return rej("IMPORT_MANIFEST", `包里没有 ${REPORT_FILE}`, REPORT_FILE)
  const hash = contentHash(src)
  if (hash !== m.contentHash) return rej("IMPORT_HASH", `内容哈希不一致（清单 ${m.contentHash}，实际 ${hash}）：包在生成后被改动过`, "manifest.json", "/contentHash")
  const sys = JSON.parse(readFileSync(path.join(src, "system.json"), "utf8"))
  if (sys.id !== m.system.id || sys.name !== m.system.name) return rej("IMPORT_MANIFEST", `清单里的设计系统 ${m.system.id}「${m.system.name}」和 source/system.json 不一致`, "manifest.json", "/system")
  for (const sub of ["components", "patterns"] as const) {
    const actual = itemsOf(src, sub), listed = [...m[sub]].sort()
    if (JSON.stringify(actual) !== JSON.stringify(listed)) {
      const miss = actual.filter((x) => !listed.includes(x)), extra = listed.filter((x) => !actual.includes(x))
      return rej("IMPORT_MANIFEST", `清单的 ${sub} 和文件不一致：${[...miss.map((x) => `多出文件 ${x}`), ...extra.map((x) => `缺少文件 ${x}`)].join("；")}`, "manifest.json", `/${sub}`)
    }
  }
  const v = validateSource(src)
  const hard = v.errors.filter((i) => REJECT_CODES.has(i.code))
  if (hard.length) return { ok: false, manifest: m, validation: v, rejected: hard.map((i) => ({ ...i, code: "IMPORT_INVALID", message: `${i.code}：${i.message}` })) }
  return { ok: true, manifest: m, rejected: [], validation: v }
}
