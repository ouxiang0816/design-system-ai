// ds-store (spec §3, §9): one folder per design system; source/ is the only editable layer, releases/ are immutable.
// Two services share one store: role "admin" (back office: import) and role "octo" (editing, publishing, sessions).
import { diffPaths } from "./diff.ts"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import type { Issue, Result, Source } from "../core/types.ts"
import { renderChecks } from "../core/renderCheck.ts"
import { expand } from "../core/combos.ts"
import { loadSource } from "../core/io.ts"
import { validateSource } from "../core/validate.ts"
import { build, skillNameOf } from "../build/build.ts"
import { aliasUntil, renameClassIn } from "../core/aliases.ts"
import { KIT_VERSION as KIT_VERSION_TAG } from "../core/version.ts"
import type { Component, Tokens } from "../core/types.ts"
import { releaseManifest, sourceHash, writeTree } from "../build/write.ts"
import { DsError, queued, readJson, withLock, writeAtomic, writeJson } from "./fsx.ts"
import { inStoreTransaction } from "./transaction.ts"
import { zipDir } from "../package/zip.ts"
import { checkPackage, needsFixOf, openPackage, REJECT_CODES, REPORT_FILE } from "../package/package.ts"

export type Role = "admin" | "octo"
export type SourceKind = "system" | "tokens" | "styles" | "component" | "pattern" | "guide" | "index"
type Change = { rev: number; at: string; by: string; kind: string; target?: { type: string; uid?: string; id?: string }; summary?: string }
export type Pending = { id: string; by: string; at: string; kind: "token" | "component" | "pattern" | "guide"; key: string; summary: string; content: unknown; baseRevision: number; baseHash?: string }
type Draft = { $schema: "octo-ds-draft/1"; revision: number; baseRelease: string | null; changes: Change[]; needsFix: Record<string, Issue[]>; pending: Pending[] }
type Pointer = { $schema: "octo-ds-pointer/1"; current: string; movedAt: string; movedBy?: string; history: { from: string | null; to: string; at: string; by?: string; reason: "publish" | "rollback" }[] }
type RegistryEntry = { name: string; status: "unpublished" | "published" | "disabled"; current?: string | null; skillName: string; lastImport?: string; author?: string; description?: string; cover?: string; admins?: string[]; updatedAt?: string }
type Registry = { $schema: "octo-ds-registry/1"; default?: string | null; systems: Record<string, RegistryEntry> }
type Bindings = { $schema: "octo-ds-bindings/1"; sessions: Record<string, Record<string, { releaseId: string; boundAt: string; upgradedFrom?: string }>> }
type Release = ReturnType<typeof releaseManifest>

const now = () => new Date().toISOString()
/** 发布版本目录里的 Skill 包文件名 */
export const SKILL_ZIP = "skill.zip"
const ridNum = (r: string) => Number(r.slice(1))
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/
const cmpVer = (a: string, b: string) => {
  const x = SEMVER.exec(a)!.slice(1).map(Number), y = SEMVER.exec(b)!.slice(1).map(Number)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

export type PublishHooks = { beforeRename?: (buildingDir: string) => void; beforePointer?: () => void }
/** Trusted host dependency. HTTP/MCP callers cannot override the publishing checks. */
export type StoreOptions = { render?: (source: Source) => Promise<Issue[]> }

const entryHash = (content: unknown) => createHash("sha256").update(JSON.stringify(content, (_key, value) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : value) ?? "undefined").digest("hex")

export class Store {
  /** test hooks for failure injection; never set in production */
  hooks: PublishHooks = {}
  constructor(public root: string, public role: Role, public by: string = role, private options: StoreOptions = {}) {}

  // ---------------------------------------------------------------- paths and reads
  private dir(id: string) {
    if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new DsError("ID_FORMAT", `设计系统 id 不合法：${id}`)
    return path.join(this.root, id)
  }
  private need(role: Role) {
    if (this.role !== role) throw new DsError("ROLE_FORBIDDEN", `这个操作只能由${role === "octo" ? " Octo" : "管理后台"}服务执行`, 403)
  }
  private sysLock = (id: string) => path.join(this.dir(id), ".lock")
  private storeLock = () => path.join(this.root, ".lock")
  private withSystem<T>(id: string, fn: () => Promise<T> | T) {
    const lock = this.sysLock(id)
    return inStoreTransaction({ root: this.root, by: this.by, role: this.role, system: id }, () =>
      queued(`sys:${this.root}:${id}`, () => withLock(lock, this.role, fn)))
  }
  private withStore<T>(fn: () => Promise<T> | T) {
    return inStoreTransaction({ root: this.root, by: this.by, role: this.role }, () =>
      queued(`store:${this.root}`, () => withLock(this.storeLock(), this.role, fn)))
  }

  registry(): Registry {
    const reg = readJson(path.join(this.root, "registry.json"), { $schema: "octo-ds-registry/1", default: null, systems: {} } as Registry)
    // Skill 名一律按 id 算（旧数据里是 <id>-design-system），下次写登记表时一起改掉
    for (const [id, e] of Object.entries(reg.systems)) e.skillName = skillNameOf(id)
    return reg
  }
  draft(id: string): Draft { return readJson(path.join(this.dir(id), "draft.json"), { $schema: "octo-ds-draft/1", revision: 0, baseRelease: null, changes: [], needsFix: {}, pending: [] } as Draft) }
  pointer(id: string): Pointer | undefined { const p = path.join(this.dir(id), "pointer.json"); return existsSync(p) ? readJson<Pointer>(p) : undefined }
  releaseIds(id: string) {
    const d = path.join(this.dir(id), "releases")
    return existsSync(d) ? readdirSync(d).filter((r) => /^r\d+$/.test(r) && existsSync(path.join(d, r, "release.json"))).sort((a, b) => ridNum(a) - ridNum(b)) : []
  }
  release(id: string, rid: string): Release { return readJson(path.join(this.dir(id), "releases", rid, "release.json")) }
  sourceDir(id: string) { return path.join(this.dir(id), "source") }

  listSystems() {
    const reg = this.registry()
    return Object.entries(reg.systems).map(([id, e]) => {
      const cur = this.pointer(id)?.current
      const hash = existsSync(this.sourceDir(id)) ? sourceHash(this.sourceDir(id)) : null
      return { id, ...e, default: reg.default === id, current: cur ?? null, version: cur ? this.release(id, cur).version : null, revision: this.draft(id).revision, unpublished: !cur || this.release(id, cur).sourceHash !== hash }
    })
  }
  getSystem(id: string) {
    const e = this.registry().systems[id]
    if (!e) throw new DsError("NOT_FOUND", `没有设计系统 ${id}`, 404)
    const d = this.draft(id)
    return { id, ...e, draft: { revision: d.revision, baseRelease: d.baseRelease, needsFix: d.needsFix, pending: d.pending, changes: d.changes.slice(-50) }, pointer: this.pointer(id) ?? null, releases: this.releaseIds(id).map((r) => { const m = this.release(id, r); return { releaseId: r, version: m.version, note: m.note, publishedAt: m.publishedAt, publishedBy: m.publishedBy } }) }
  }

  // ---------------------------------------------------------------- source
  /** Relative path of a source item, or undefined if it does not exist yet. */
  private locate(id: string, kind: SourceKind, key?: string): string | undefined {
    const src = this.sourceDir(id)
    switch (kind) {
      case "system": return "system.json"
      case "tokens": return "tokens.json"
      case "styles": return "styles/base.json"
      case "index": {
        if (key !== "components" && key !== "patterns") throw new DsError("SCHEMA_INVALID", "index 的 key 只能是 components 或 patterns")
        return `${key}/index.json`
      }
      case "guide": {
        const g = readJson<{ docs: { id: string; file: string }[] }>(path.join(src, "guides/index.json"), { docs: [] })
        const doc = g.docs.find((d) => d.id === key)
        return doc ? `guides/${doc.file}` : undefined
      }
      case "component": case "pattern": {
        const sub = kind === "component" ? "components" : "patterns"
        const base = path.join(src, sub)
        if (!existsSync(base)) return undefined
        for (const cat of readdirSync(base).sort()) {
          const f = path.join(base, cat, key!, `${kind}.json`)
          if (statSync(path.join(base, cat)).isDirectory() && existsSync(f)) return `${sub}/${cat}/${key}/${kind}.json`
        }
        return undefined
      }
    }
  }

  getSource(id: string, kind: SourceKind, key?: string) {
    const rel = this.locate(id, kind, key)
    if (!rel || !existsSync(path.join(this.sourceDir(id), rel))) throw new DsError("NOT_FOUND", `草稿里没有 ${kind}${key ? `/${key}` : ""}`, 404)
    const raw = readFileSync(path.join(this.sourceDir(id), rel), "utf8")
    return { kind, key, file: rel, revision: this.draft(id).revision, content: rel.endsWith(".json") ? JSON.parse(raw) : raw }
  }

  /** Files to write for a candidate (relative path -> content); index updates for new components / patterns. */
  private plan(id: string, kind: SourceKind, key: string | undefined, content: unknown): { files: Record<string, string>; remove: string[]; created: boolean; target: Change["target"] } {
    const existing = this.locate(id, kind, key)
    const files: Record<string, string> = {}
    const remove: string[] = []
    const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n"
    if (kind === "guide") {
      if (!existing) throw new DsError("NOT_FOUND", `没有文字规范 ${key}；新增文字规范请先改 guides/index.json`, 404)
      if (typeof content !== "string") throw new DsError("SCHEMA_INVALID", "文字规范内容必须是 Markdown 文本")
      files[existing] = content
      return { files, remove, created: false, target: { type: "guide", id: key } }
    }
    if (typeof content !== "object" || !content) throw new DsError("SCHEMA_INVALID", "内容必须是 JSON 对象")
    const c = content as { id?: string; uid?: string; category?: string }
    if (kind === "component" || kind === "pattern") {
      if (c.id !== key) throw new DsError("ID_FORMAT", `内容里的 id（${c.id}）和路径里的 ${key} 不一致`)
      if (!c.category) throw new DsError("SCHEMA_INVALID", "缺少 category")
      const sub = kind === "component" ? "components" : "patterns"
      const rel = `${sub}/${c.category}/${key}/${kind}.json`
      files[rel] = json(content)
      if (existing && existing !== rel) remove.push(existing)
      // keep the index in step: new item or moved category
      const idxRel = `${sub}/index.json`
      const idx = readJson<{ $schema: string; categories: { id: string; label: string; order: number; items: string[] }[] }>(path.join(this.sourceDir(id), idxRel), { $schema: "octo-index/1", categories: [] })
      const inCat = idx.categories.find((x) => x.items.includes(key!))
      if (!inCat || inCat.id !== c.category) {
        if (inCat) inCat.items = inCat.items.filter((x) => x !== key)
        let cat = idx.categories.find((x) => x.id === c.category)
        if (!cat) idx.categories.push((cat = { id: c.category, label: c.category, order: idx.categories.length + 1, items: [] }))
        cat.items.push(key!)
        idx.categories = idx.categories.filter((x) => x.items.length)
        files[idxRel] = json(idx)
      }
      return { files, remove, created: !existing, target: { type: kind, uid: c.uid, id: key } }
    }
    files[existing!] = json(content)
    return { files, remove, created: false, target: { type: kind === "index" ? "index" : kind, id: key } }
  }

  /** Validate the whole draft with a candidate applied, without writing. */
  validate(id: string, candidate?: { kind: SourceKind; key?: string; content: unknown }): Result {
    if (!candidate) return validateSource(this.sourceDir(id))
    const p = this.plan(id, candidate.kind, candidate.key, candidate.content)
    const tmp = mkdtempSync(path.join(os.tmpdir(), "dskit-cand-"))
    try {
      cpSync(this.sourceDir(id), tmp, { recursive: true })
      for (const r of p.remove) rmSync(path.join(tmp, r), { force: true })
      for (const [rel, c] of Object.entries(p.files)) writeAtomic(path.join(tmp, rel), c)
      return validateSource(tmp)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }

  /** Write one source item: expectedRevision must match; the whole draft must validate with it. */
  async putSource(id: string, kind: SourceKind, key: string | undefined, content: unknown, expectedRevision: number, summary?: string) {
    this.need("octo")
    return this.withSystem(id, () => this.writeSource(id, kind, key, content, expectedRevision, summary))
  }

  /**
   * Write several existing items as one edit (the site's form editing: tokens + components + Pixso links, saved with
   * 「完成」). Validated together with the same rule as putSource (no new errors); one revision, one change entry per item.
   * Creating items is not supported here (use putSource / proposals).
   */
  async putBatch(id: string, edits: { kind: SourceKind; key?: string; content: unknown; summary?: string }[], expectedRevision: number) {
    this.need("octo")
    if (!edits.length) throw new DsError("SCHEMA_INVALID", "没有要保存的修改")
    return this.withSystem(id, () => {
      const draft = this.draft(id)
      if (draft.revision !== expectedRevision)
        throw new DsError("REVISION_CONFLICT", `草稿已被修改（当前修订号 ${draft.revision}，你基于 ${expectedRevision}），请刷新后再改`, 409, { revision: draft.revision })
      const plans = edits.map((e) => {
        if (!this.locate(id, e.kind, e.key) || !existsSync(path.join(this.sourceDir(id), this.locate(id, e.kind, e.key)!)))
          throw new DsError("NOT_FOUND", `草稿里没有 ${e.kind}${e.key ? `/${e.key}` : ""}，批量保存只能改已有内容`, 404)
        const p = this.plan(id, e.kind, e.key, e.content)
        if (p.remove.length || Object.keys(p.files).some((f) => f.endsWith("index.json"))) throw new DsError("SCHEMA_INVALID", `${e.key ?? e.kind}：批量保存不能改分类`, 400)
        return { e, p }
      })
      const seen = new Set<string>()
      for (const { p } of plans) for (const f of Object.keys(p.files)) { if (seen.has(f)) throw new DsError("SCHEMA_INVALID", `同一个文件改了两次：${f}`); seen.add(f) }
      const tmp = mkdtempSync(path.join(os.tmpdir(), "dskit-batch-"))
      let result: Result
      try {
        cpSync(this.sourceDir(id), tmp, { recursive: true })
        for (const { p } of plans) for (const [rel, c] of Object.entries(p.files)) writeAtomic(path.join(tmp, rel), c)
        result = validateSource(tmp)
      } finally {
        rmSync(tmp, { recursive: true, force: true })
      }
      const sig = (i: Issue) => `${i.file}|${i.code}|${i.path}|${i.message}`
      const before = new Set(validateSource(this.sourceDir(id)).errors.map(sig))
      const added = result.errors.filter((i) => !before.has(sig(i)))
      if (added.length) return { ...result, ok: false, errors: added, written: false, revision: draft.revision }
      for (const { p } of plans) for (const [rel, c] of Object.entries(p.files)) writeAtomic(path.join(this.sourceDir(id), rel), c)
      const rev = draft.revision + 1
      draft.revision = rev
      const at = now()
      for (const { e, p } of plans) draft.changes.push({ rev, at, by: this.by, kind: "update", target: p.target, summary: e.summary ?? `修改 ${e.kind}${e.key ? ` ${e.key}` : ""}` })
      draft.needsFix = needsFixOf(this.sourceDir(id), result.errors)
      writeJson(path.join(this.dir(id), "draft.json"), draft)
      return { ...result, written: true, revision: rev }
    })
  }

  /** Draft changes since the last release (what the next publish contains). */
  changesSince(id: string) {
    const last = this.lastPublishedRevision(id) ?? -1
    return this.draft(id).changes.filter((c) => c.rev > last)
  }

  /** Caller must hold the system lock; source, proposal removal and audit entry form one write. */
  private writeSource(id: string, kind: SourceKind, key: string | undefined, content: unknown, expectedRevision: number, summary?: string, acceptedId?: string) {
    const draft = this.draft(id)
    if (draft.revision !== expectedRevision)
      throw new DsError("REVISION_CONFLICT", `草稿已被修改（当前修订号 ${draft.revision}，你基于 ${expectedRevision}），请重新读取后再改`, 409, { revision: draft.revision })
    const result = this.validate(id, { kind, key, content })
    // a write may not add errors; errors that were already there (e.g. imported needsFix items) do not block it
    const sig = (i: Issue) => `${i.file}|${i.code}|${i.path}|${i.message}`
    const before = new Set(validateSource(this.sourceDir(id)).errors.map(sig))
    const added = result.errors.filter((i) => !before.has(sig(i)))
    if (added.length) return { ...result, ok: false, errors: added, written: false, revision: draft.revision }
    const p = this.plan(id, kind, key, content)
    for (const r of p.remove) rmSync(path.join(this.sourceDir(id), r), { force: true })
    for (const [rel, c] of Object.entries(p.files)) writeAtomic(path.join(this.sourceDir(id), rel), c)
    const rev = draft.revision + 1
    draft.revision = rev
    draft.changes.push({ rev, at: now(), by: this.by, kind: acceptedId ? "accept" : p.created ? "create" : "update", target: p.target, summary: summary ?? `${p.created ? "新增" : "修改"} ${kind}${key ? ` ${key}` : ""}` })
    if (acceptedId) draft.pending = draft.pending.filter((p) => p.id !== acceptedId)
    draft.needsFix = needsFixOf(this.sourceDir(id), result.errors)
    writeJson(path.join(this.dir(id), "draft.json"), draft)
    return { ...result, written: true, revision: rev }
  }

  // ---------------------------------------------------------------- W11 rename and delete protection
  /**
   * Change the whole source in one step (renames touch many files): copy -> mutate -> validate (no new errors) -> swap in.
   * One revision, one change entry.
   */
  private rewrite(id: string, expectedRevision: number, mutate: (dir: string) => void, change: { kind: string; target: Change["target"]; summary: string }) {
    const draft = this.draft(id)
    if (draft.revision !== expectedRevision)
      throw new DsError("REVISION_CONFLICT", `草稿已被修改（当前修订号 ${draft.revision}，你基于 ${expectedRevision}），请重新读取后再改`, 409, { revision: draft.revision })
    const tmp = path.join(this.dir(id), `.rewrite-${process.pid}-${Date.now().toString(36)}`)
    const old = `${tmp}-old`
    try {
      cpSync(this.sourceDir(id), tmp, { recursive: true })
      mutate(tmp)
      const result = validateSource(tmp)
      const sig = (i: Issue) => `${i.file}|${i.code}|${i.path}|${i.message}`
      const before = new Set(validateSource(this.sourceDir(id)).errors.map(sig))
      const added = result.errors.filter((i) => !before.has(sig(i)))
      if (added.length) return { ...result, ok: false, errors: added, written: false, revision: draft.revision }
      renameSync(this.sourceDir(id), old)
      renameSync(tmp, this.sourceDir(id))
      const rev = draft.revision + 1
      draft.revision = rev
      draft.changes.push({ rev, at: now(), by: this.by, ...change })
      draft.needsFix = needsFixOf(this.sourceDir(id), result.errors)
      writeJson(path.join(this.dir(id), "draft.json"), draft)
      return { ...result, written: true, revision: rev }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
      rmSync(old, { recursive: true, force: true })
    }
  }

  private lastVersion(id: string) { return this.releaseIds(id).map((r) => this.release(id, r).version).sort(cmpVer).pop() }

  /** Files under a source dir with the given extensions (relative paths). */
  private sourceFiles(dir: string, exts: string[]): string[] {
    const out: string[] = []
    const walk = (d: string) => { for (const e of readdirSync(path.join(dir, d), { withFileTypes: true })) { const r = d ? `${d}/${e.name}` : e.name; if (e.isDirectory()) walk(r); else if (exts.some((x) => e.name.endsWith(x))) out.push(r) } }
    walk("")
    return out
  }

  /**
   * Rename a token everywhere (token references, component / pattern / base styles, guide text). The old name stays as an
   * alias (`--old: var(--new)`) through the next major version so pages built on it keep rendering.
   */
  async renameToken(id: string, from: string, to: string, expectedRevision: number) {
    this.need("octo")
    if (!/^[a-z][a-z0-9-]*$/.test(to)) throw new DsError("ID_FORMAT", `新名 ${to} 只能用小写字母、数字和连字符，以字母开头`)
    return this.withSystem(id, () => {
      const doc = this.getSource(id, "tokens").content as Tokens
      if (!doc.tokens[from]) throw new DsError("NOT_FOUND", `没有 Token ${from}`, 404)
      if (doc.tokens[to]) throw new DsError("ID_DUPLICATE", `已经有 Token ${to}`, 409)
      const subs = typeof doc.tokens[from].$value === "string" ? [] : Object.keys(doc.tokens[from].$value as object).map((k) => k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()))
      const esc = (x: string) => x.replace(/[-]/g, "\\-")
      const cssVar = (text: string) => subs.reduce((t, k) => t.replace(new RegExp(`--${esc(from)}-${esc(k)}(?![\\w-])`, "g"), `--${to}-${k}`), text.replace(new RegExp(`--${esc(from)}(?![\\w-])`, "g"), `--${to}`))
      const ref = (text: string) => text.replace(new RegExp(`\\{${esc(from)}\\}`, "g"), `{${to}}`)
      return this.rewrite(id, expectedRevision, (dir) => {
        const tokens = Object.fromEntries(Object.entries(doc.tokens).map(([n, t]) => [n === from ? to : n, JSON.parse(ref(JSON.stringify(t)))]))
        const aliases = Object.fromEntries(Object.entries(doc.aliases ?? {}).filter(([o]) => o !== to).map(([o, a]) => [o, a.to === from ? { ...a, to } : a]))
        aliases[from] = { to, until: aliasUntil(this.lastVersion(id)), at: now() }
        writeAtomic(path.join(dir, "tokens.json"), JSON.stringify({ ...doc, tokens, aliases }, null, 2) + "\n")
        for (const rel of this.sourceFiles(dir, [".json", ".md"])) {
          if (rel === "tokens.json") continue
          const text = readFileSync(path.join(dir, rel), "utf8")
          const next = ref(cssVar(text))
          if (next !== text) writeAtomic(path.join(dir, rel), next)
        }
      }, { kind: "rename", target: { type: "token", uid: doc.tokens[from].uid, id: to }, summary: `Token 改名：${from} → ${to}（旧名保留到 ${aliasUntil(this.lastVersion(id))} 之前）` })
    })
  }

  /** Rename one of a component's classes (usually its root class). The old class keeps the same styles through the next major. */
  async renameComponentClass(id: string, componentId: string, from: string, to: string, expectedRevision: number) {
    this.need("octo")
    if (!/^[a-z][a-z0-9-]*$/.test(to)) throw new DsError("ID_FORMAT", `新类名 ${to} 只能用小写字母、数字和连字符，以字母开头`)
    return this.withSystem(id, () => {
      const comp = this.getSource(id, "component", componentId)
      const c = comp.content as Component
      const has = (rules: { selector: string }[], cls: string) => rules.some((r) => new RegExp(`\\.${cls.replace(/[-]/g, "\\-")}(?![\\w-])`).test(r.selector))
      if (!has(c.styles.rules, from)) throw new DsError("NOT_FOUND", `组件 ${componentId} 的样式里没有类 ${from}`, 404)
      const src = loadSource(this.sourceDir(id))
      const users = [...src.components.filter((x) => x.data.id !== componentId && has(x.data.styles.rules, to)).map((x) => `组件 ${x.data.id}`), ...(has(src.styles?.rules ?? [], to) ? ["基础样式"] : []), ...(has(c.styles.rules, to) ? [`组件 ${componentId} 自己`] : [])]
      if (users.length) throw new DsError("ID_DUPLICATE", `类名 ${to} 已被 ${users.join("、")} 使用`, 409)
      const until = aliasUntil(this.lastVersion(id))
      return this.rewrite(id, expectedRevision, (dir) => {
        const keep = { docs: c.docs, name: c.name, enName: c.enName, id: c.id, category: c.category, uid: c.uid }
        const pixso = c.design?.pixso
        const next = { ...renameClassIn(c, from, to), ...keep } as Component
        if (pixso) next.design = { ...next.design, pixso: { ...renameClassIn(pixso, from, to), url: pixso.url, fileKey: pixso.fileKey, nodeId: pixso.nodeId, ...(pixso.identityClass ? { identityClass: pixso.identityClass === from ? to : pixso.identityClass } : {}) } as typeof pixso }
        next.aliases = [...(c.aliases ?? []).filter((a) => a.from !== to).map((a) => (a.to === from ? { ...a, to } : a)), { from, to, until, at: now() }]
        writeAtomic(path.join(dir, comp.file), JSON.stringify(next, null, 2) + "\n")
        // pattern skeletons that write the class in raw HTML or region classes follow the rename
        for (const p of src.patterns) {
          const layout = renameClassIn(p.data.layout, from, to)
          if (JSON.stringify(layout) !== JSON.stringify(p.data.layout)) writeAtomic(path.join(dir, p.file), JSON.stringify({ ...p.data, layout }, null, 2) + "\n")
        }
      }, { kind: "rename", target: { type: "component", uid: c.uid, id: componentId }, summary: `组件 ${c.name} ${c.enName} 类名改名：${from} → ${to}（旧类名保留到 ${until} 之前）` })
    })
  }

  /** Deprecate (or bring back) a component: styles stay, it leaves the Agent's catalog. Deleting needs a published deprecation. */
  async setComponentStatus(id: string, componentId: string, status: "deprecated" | "stable", expectedRevision: number) {
    this.need("octo")
    return this.withSystem(id, () => {
      const comp = this.getSource(id, "component", componentId)
      const c = comp.content as Component
      if (c.status === status) return { ok: true, errors: [], warnings: [], written: false, revision: this.draft(id).revision, unchanged: true }
      return this.rewrite(id, expectedRevision, (dir) => writeAtomic(path.join(dir, comp.file), JSON.stringify({ ...c, status }, null, 2) + "\n"),
        status === "deprecated"
          ? { kind: "deprecate", target: { type: "component", uid: c.uid, id: componentId }, summary: `停用组件 ${c.name} ${c.enName}（样式保留，旧页面不受影响；Agent 不再使用）` }
          : { kind: "update", target: { type: "component", uid: c.uid, id: componentId }, summary: `恢复组件 ${c.name} ${c.enName}` })
    })
  }

  /** Whether the current release already contains this component as deprecated (the condition for deleting it). */
  deprecationPublished(id: string, componentId: string) {
    const cur = this.pointer(id)?.current
    if (!cur) return true // never published: nothing to protect
    const f = path.join(this.dir(id), "releases", cur, "site", "components", "index.json")
    if (!existsSync(f)) return false
    const ix = readJson<{ items: string[] }>(f, { items: [] })
    const item = ix.items.find((x) => x.split("/")[1] === componentId)
    if (!item) return true // not in the current release at all
    return readJson<{ status?: string }>(path.join(this.dir(id), "releases", cur, "site", "components", item), {}).status === "deprecated"
  }

  /** Delete a component. Only after its deprecation has been published (old pages had a version to migrate); a major change. */
  async deleteComponent(id: string, componentId: string, expectedRevision: number) {
    this.need("octo")
    return this.withSystem(id, () => {
      const comp = this.getSource(id, "component", componentId)
      const c = comp.content as Component
      if (c.status !== "deprecated") throw new DsError("DELETE_NEEDS_DEPRECATE", `组件 ${c.name} 还在使用中：先停用并发布，下一个主版本再删除`, 409)
      if (!this.deprecationPublished(id, componentId)) throw new DsError("DELETE_NEEDS_DEPRECATE", `组件 ${c.name} 的停用还没有发布：先发布一次，再删除`, 409)
      const src = loadSource(this.sourceDir(id))
      const usedBy = src.patterns.filter((p) => JSON.stringify(p.data.layout).includes(`"component":"${componentId}"`)).map((p) => p.data.name)
      if (usedBy.length) throw new DsError("DELETE_IN_USE", `组件 ${c.name} 还被页面骨架使用：${usedBy.join("、")}`, 409)
      return this.rewrite(id, expectedRevision, (dir) => {
        rmSync(path.join(dir, path.dirname(comp.file)), { recursive: true, force: true })
        const idxFile = path.join(dir, "components/index.json")
        const idx = readJson<{ categories: { items: string[] }[] }>(idxFile, { categories: [] })
        idx.categories.forEach((x) => (x.items = x.items.filter((i) => i !== componentId)))
        idx.categories = idx.categories.filter((x) => x.items.length)
        writeAtomic(idxFile, JSON.stringify(idx, null, 2) + "\n")
      }, { kind: "delete", target: { type: "component", uid: c.uid, id: componentId }, summary: `删除组件 ${c.name} ${c.enName}` })
    })
  }

  // ---------------------------------------------------------------- pending proposals (Agent -> admin)
  /** A proposal as a whole-item candidate: kind "token" edits one token inside tokens.json (content null = delete it). */
  private candidateOf(id: string, kind: Pending["kind"], key: string, content: unknown): { kind: SourceKind; key?: string; content: unknown } {
    if (kind !== "token") return { kind, key, content }
    const tokens = structuredClone(this.getSource(id, "tokens").content)
    if (content === null) delete tokens.tokens[key]
    else tokens.tokens[key] = content
    return { kind: "tokens", content: tokens }
  }

  private pendingBase(id: string, kind: Pending["kind"], key: string): unknown {
    if (kind === "token") return this.getSource(id, "tokens").content.tokens[key]
    return this.locate(id, kind, key) ? this.getSource(id, kind, key).content : undefined
  }

  private componentExists(id: string, key: string) {
    return loadSource(this.sourceDir(id)).components.some((c) => c.data.id === key)
  }

  /** Browser render check for one component: the candidate (with the rest of the draft as context), or the draft's own when omitted. */
  private async renderComponent(id: string, key: string, candidate?: Component): Promise<Issue[]> {
    const source = loadSource(this.sourceDir(id))
    const entry = source.components.find((c) => c.data.id === key)
    const one = candidate
      ? { file: entry?.file ?? `components/${candidate.category}/${candidate.id}/component.json`, data: candidate }
      : undefined
    const only = { ...source, components: one ? [one] : source.components.filter((c) => c.data.id === key) }
    return this.options.render ? this.options.render(only) : renderChecks(only, only.components.map((c) => c.data))
  }

  /** Validate a proposal against the draft; when it adds no errors, queue it in draft.pending for an admin to accept. */
  async propose(id: string, p: { kind: Pending["kind"]; key: string; content: unknown; summary: string }) {
    this.need("octo")
    return this.withSystem(id, async () => {
      const c = this.candidateOf(id, p.kind, p.key, p.content)
      const result = this.validate(id, c)
      const sig = (i: Issue) => `${i.file}|${i.code}|${i.path}|${i.message}`
      const before = new Set(validateSource(this.sourceDir(id)).errors.map(sig))
      const added = result.errors.filter((i) => !before.has(sig(i)))
      if (added.length) return { ok: false, queued: false, errors: added, warnings: result.warnings }
      // 组件提交时就在浏览器里渲染一次（发布前的同一项检查提前做），只拦这次修改新带来的渲染问题
      if (p.kind === "component") {
        const after = await this.renderComponent(id, p.key, p.content as Component)
        const skipped = after.filter((i) => i.code === "RENDER_SKIPPED")
        const errs = after.filter((i) => i.level === "error")
        const old = errs.length && this.componentExists(id, p.key) ? new Set((await this.renderComponent(id, p.key)).map((i) => i.message)) : new Set<string>()
        const fresh = errs.filter((i) => !old.has(i.message))
        if (fresh.length) return { ok: false, queued: false, errors: fresh, warnings: result.warnings }
        result.warnings.push(...skipped)
      }
      const draft = this.draft(id)
      const item: Pending = { id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, by: this.by, at: now(), kind: p.kind, key: p.key, summary: p.summary, content: p.content, baseRevision: draft.revision, baseHash: entryHash(this.pendingBase(id, p.kind, p.key)) }
      draft.pending.push(item)
      writeJson(path.join(this.dir(id), "draft.json"), draft)
      return { ok: true, queued: true, pendingId: item.id, errors: [], warnings: result.warnings }
    })
  }

  pendingList(id: string) { return this.draft(id).pending }

  /** Review view of one proposal: who / when / what, whether it is new, and the field-level changes (before → after). */
  pendingDiff(id: string, pendingId: string, max = 50) {
    const item = this.draft(id).pending.find((x) => x.id === pendingId)
    if (!item) throw new DsError("NOT_FOUND", `没有待确认的修改 ${pendingId}`, 404)
    const before = this.pendingBase(id, item.kind, item.key)
    const changes = typeof item.content === "string" || typeof before === "string"
      ? (before === item.content ? [] : [{ path: "文本", before, after: item.content }])
      : diffPaths(before, item.content, max)
    const stale = item.baseHash !== undefined ? item.baseHash !== entryHash(before) : item.baseRevision !== this.draft(id).revision
    return { id: item.id, by: item.by, at: item.at, kind: item.kind, key: item.key, summary: item.summary, isNew: before === undefined, isDelete: item.content === null, stale, changes }
  }

  /** Accept a proposal: written into the draft like any edit (validated again against the current draft). */
  async acceptPending(id: string, pendingId: string) {
    this.need("octo")
    return this.withSystem(id, () => {
      const draft = this.draft(id)
      const item = draft.pending.find((x) => x.id === pendingId)
      if (!item) throw new DsError("NOT_FOUND", `没有待确认的修改 ${pendingId}`, 404)
      const unchanged = item.baseHash !== undefined
        ? item.baseHash === entryHash(this.pendingBase(id, item.kind, item.key))
        : item.baseRevision === draft.revision
      if (!unchanged) throw new DsError("REVISION_CONFLICT", `「${item.key}」在提案提交后已被修改，未覆盖当前内容。请让 Agent 重新读取草稿并提交修改`, 409, { pendingId, baseRevision: item.baseRevision, revision: draft.revision })
      const c = this.candidateOf(id, item.kind, item.key, item.content)
      return this.writeSource(id, c.kind, c.key, c.content, draft.revision, `接受 Agent 的修改：${item.summary}`, pendingId)
    })
  }

  async rejectPending(id: string, pendingId: string) {
    this.need("octo")
    return this.withSystem(id, () => {
      const d = this.draft(id)
      if (!d.pending.some((x) => x.id === pendingId)) throw new DsError("NOT_FOUND", `没有待确认的修改 ${pendingId}`, 404)
      d.pending = d.pending.filter((x) => x.id !== pendingId)
      writeJson(path.join(this.dir(id), "draft.json"), d)
      return { ok: true }
    })
  }

  // ---------------------------------------------------------------- preview, publish, rollback
  async preview(id: string, only?: string[]) {
    this.need("octo")
    return this.withSystem(id, () => {
      const r = validateSource(this.sourceDir(id))
      if (r.errors.some((i) => REJECT_CODES.has(i.code))) return { ...r, built: false }
      let b
      try { b = build(loadSource(this.sourceDir(id)), { version: "0.0.0-preview", only }) } catch (e) { return { ...r, ok: false, built: false, buildError: (e as Error).message } }
      const w = writeTree(path.join(this.dir(id), "preview"), b.files, { prune: !only })
      return { ...r, built: true, stats: b.stats, written: w.written.length, unchanged: w.unchanged, removed: w.removed.length }
    })
  }

  /** The version the next publish would get (deletions / renames -> major, additions / imports -> minor, else patch). */
  nextVersion(id: string) { return this.suggestVersion(id, this.draft(id)) }
  private suggestVersion(id: string, draft: Draft) {
    const last = this.releaseIds(id).map((r) => this.release(id, r).version).sort(cmpVer).pop()
    if (!last) return "1.0.0"
    const since = draft.changes.filter((c) => c.rev > (this.lastPublishedRevision(id) ?? -1))
    const [M, m, p] = SEMVER.exec(last)!.slice(1).map(Number)
    // 版本号按 1.0 → 1.1 → 1.2 递增（显示时省略末位 .0）；删除 / 改名不兼容旧页面，升主版本 2.0
    void p
    if (since.some((c) => c.kind === "delete" || c.kind === "rename")) return `${M + 1}.0.0`
    return `${M}.${m + 1}.0`
  }
  private lastPublishedRevision(id: string) {
    const ids = this.releaseIds(id)
    return ids.length ? (this.release(id, ids[ids.length - 1]).stats as { draftRevision?: number }).draftRevision : undefined
  }

  /** lock -> source snapshot -> build into releases/<rid>.building -> checks -> rename -> pointer. Any failure: pointer unchanged. */
  async publish(id: string, opts: { note: string; version?: string; allowUnchanged?: boolean }) {
    this.need("octo")
    if (!opts.note?.trim()) throw new DsError("PUBLISH_INVALID", "发布说明不能为空")
    return this.withSystem(id, async () => {
      const srcDir = this.sourceDir(id)
      const v = validateSource(srcDir)
      if (!v.ok) throw new DsError("PUBLISH_INVALID", `草稿有 ${v.errors.length} 个错误，不能发布`, 422, v)
      const hash = sourceHash(srcDir)
      const ptr = this.pointer(id)
      if (ptr && this.release(id, ptr.current).sourceHash === hash && !opts.allowUnchanged)
        throw new DsError("PUBLISH_UNCHANGED", `草稿和当前版本 ${ptr.current} 完全相同，没有需要发布的修改`, 409)
      const draft = this.draft(id)
      const ids = this.releaseIds(id)
      const rid = `r${(ids.length ? ridNum(ids[ids.length - 1]) : 0) + 1}`
      const latest = ids.map((r) => this.release(id, r).version).sort(cmpVer).pop()
      const version = opts.version ?? this.suggestVersion(id, draft)
      if (!SEMVER.test(version)) throw new DsError("PUBLISH_VERSION", `版本号 ${version} 不是 x.y.z 格式`)
      if (latest && cmpVer(version, latest) <= 0) throw new DsError("PUBLISH_VERSION", `版本号 ${version} 必须大于已发布的 ${latest}`)

      // snapshot: build from a copy so concurrent readers never see a half-built source
      const snap = mkdtempSync(path.join(os.tmpdir(), "dskit-snap-"))
      const relDir = path.join(this.dir(id), "releases")
      const building = path.join(relDir, `${rid}.building`)
      try {
        cpSync(srcDir, snap, { recursive: true })
        const source = loadSource(snap)
        let rendered: Issue[]
        try {
          rendered = await (this.options.render ? this.options.render(source) : renderChecks(source, source.components.map((c) => c.data)))
        } catch (e) {
          throw new DsError("PUBLISH_RENDER_FAILED", `浏览器渲染检查失败，没有发布：${(e as Error).message}`, 422)
        }
        if (rendered.some((i) => i.code === "RENDER_SKIPPED"))
          throw new DsError("PUBLISH_RENDER_UNAVAILABLE", "浏览器渲染检查未执行，不能发布。请检查 Octo 离屏浏览器，命令行环境请安装 Playwright Chromium 或设置 DS_KIT_CHROMIUM", 422, rendered)
        if (rendered.some((i) => i.level === "error"))
          throw new DsError("PUBLISH_RENDER_FAILED", `组件渲染检查不通过，没有发布：${rendered.filter((i) => i.level === "error").slice(0, 5).map((i) => `${i.file}：${i.message}`).join("；")}`, 422, rendered)
        const b = build(source, { version })
        rmSync(building, { recursive: true, force: true })
        writeTree(building, b.files)
        const check = agentSelfCheck(building)
        if (!check.ok) throw new DsError("PUBLISH_CHECK_FAILED", "Agent 包自检没通过，没有发布", 422, check)
        const since = draft.changes.filter((c) => c.rev > (this.lastPublishedRevision(id) ?? -1))
        const manifest = releaseManifest({
          systemId: id, releaseId: rid, version, note: opts.note.trim(), publishedAt: now(), publishedBy: this.by, sourceHash: hash,
          stats: { ...b.stats, draftRevision: draft.revision } as never,
          checks: { ok: true, validate: { errors: 0, warnings: v.warnings.length }, render: { ok: true, components: source.components.length, combos: source.components.reduce((n, c) => n + expand(c.data).length, 0), warnings: rendered }, agentCheck: check.summary },
          changes: since,
        })
        writeJson(path.join(building, "release.json"), manifest)
        // 发布时的来源快照：拉取「当前发布版本的内容」时用（草稿不一定等于已发布内容）
        cpSync(snap, path.join(building, "source"), { recursive: true })
        // Skill 包：Agent 包放在 <Skill 名>/ 下打成 zip，供 Octo 按链接下载安装
        writeAtomic(path.join(building, SKILL_ZIP), zipDir(path.join(building, "agent"), skillNameOf(id)))
        this.hooks.beforeRename?.(building)
        renameSync(building, path.join(relDir, rid))
      } catch (e) {
        rmSync(building, { recursive: true, force: true })
        if (e instanceof DsError) throw e
        throw new DsError("PUBLISH_BUILD_FAILED", `构建失败：${(e as Error).message}`, 500)
      } finally {
        rmSync(snap, { recursive: true, force: true })
      }
      // last step: move the pointer (only now do sessions see the new version)
      this.hooks.beforePointer?.()
      this.movePointer(id, rid, "publish")
      draft.baseRelease = rid
      writeJson(path.join(this.dir(id), "draft.json"), draft)
      await this.withStore(() => {
        const reg = this.registry()
        // a disabled system stays disabled when a new version is published (re-enable it in the back office)
        if (reg.systems[id]) Object.assign(reg.systems[id], { status: reg.systems[id].status === "disabled" ? "disabled" : "published", current: rid })
        writeJson(path.join(this.root, "registry.json"), reg)
      })
      return { ok: true, releaseId: rid, version, warnings: v.warnings }
    })
  }

  private movePointer(id: string, to: string, reason: "publish" | "rollback") {
    const ptr = this.pointer(id)
    const at = now()
    const next: Pointer = { $schema: "octo-ds-pointer/1", current: to, movedAt: at, movedBy: this.by, history: [...(ptr?.history ?? []), { from: ptr?.current ?? null, to, at, by: this.by, reason }] }
    writeJson(path.join(this.dir(id), "pointer.json"), next)
  }

  async rollback(id: string, releaseId: string) {
    this.need("octo")
    return this.withSystem(id, async () => {
      if (!this.releaseIds(id).includes(releaseId)) throw new DsError("NOT_FOUND", `没有发布版本 ${releaseId}`, 404)
      if (this.pointer(id)?.current === releaseId) return { ok: true, releaseId, unchanged: true }
      this.movePointer(id, releaseId, "rollback")
      await this.withStore(() => {
        const reg = this.registry()
        if (reg.systems[id]) reg.systems[id].current = releaseId
        writeJson(path.join(this.root, "registry.json"), reg)
      })
      return { ok: true, releaseId }
    })
  }

  // ---------------------------------------------------------------- sessions
  /**
   * The release a session uses. First use binds the current release; later calls return the bound one; a bound release
   * that no longer exists is rebound to the current one. Failing to record a binding never fails the resolution.
   */
  async resolve(session: string, system: string) {
    this.need("octo")
    const ptr = this.pointer(system)
    if (!ptr) throw new DsError("NOT_PUBLISHED", `设计系统 ${system} 还没有发布`, 404)
    const latest = ptr.current
    const has = (rid: string) => existsSync(path.join(this.dir(system), "releases", rid, "release.json"))
    let releaseId = latest
    let bound = false
    try {
      releaseId = await this.withStore(() => {
        const file = path.join(this.root, "bindings.json")
        const b = readJson<Bindings>(file, { $schema: "octo-ds-bindings/1", sessions: {} })
        const cur = b.sessions[session]?.[system]
        if (cur && has(cur.releaseId)) return cur.releaseId
        ;(b.sessions[session] ??= {})[system] = { releaseId: latest, boundAt: now(), ...(cur ? { upgradedFrom: cur.releaseId } : {}) }
        writeJson(file, b)
        bound = true
        return latest
      })
    } catch (e) {
      console.warn(`[ds-store] 记录会话绑定失败，本次按最新版本 ${latest} 使用：${(e as Error).message}`)
    }
    return { releaseId, root: path.join(this.dir(system), "releases", releaseId, "agent"), latest, latestNote: this.release(system, latest).note, bound }
  }

  async upgrade(session: string, system: string) {
    this.need("octo")
    const ptr = this.pointer(system)
    if (!ptr) throw new DsError("NOT_PUBLISHED", `设计系统 ${system} 还没有发布`, 404)
    return this.withStore(() => {
      const file = path.join(this.root, "bindings.json")
      const b = readJson<Bindings>(file, { $schema: "octo-ds-bindings/1", sessions: {} })
      const cur = b.sessions[session]?.[system]
      if (cur?.releaseId === ptr.current) return { releaseId: ptr.current, upgraded: false }
      ;(b.sessions[session] ??= {})[system] = { releaseId: ptr.current, boundAt: now(), ...(cur ? { upgradedFrom: cur.releaseId } : {}) }
      writeJson(file, b)
      return { releaseId: ptr.current, upgraded: true, from: cur?.releaseId ?? null }
    })
  }

  // ---------------------------------------------------------------- release files
  /** 发布版本的 Skill zip（Agent 包放在 <Skill 名>/ 下）。旧版本发布时还没有这个文件，第一次要时补打。 */
  skillZip(id: string, rid: string) {
    const r = rid === "current" ? this.pointer(id)?.current : rid
    if (!r || !this.releaseIds(id).includes(r)) throw new DsError("NOT_FOUND", `设计系统 ${id} 没有发布版本 ${rid}`, 404)
    const dir = path.join(this.dir(id), "releases", r)
    const file = path.join(dir, SKILL_ZIP)
    if (!existsSync(file)) writeAtomic(file, zipDir(path.join(dir, "agent"), skillNameOf(id)))
    return { releaseId: r, path: file, skillName: skillNameOf(id) }
  }
  /** 发布版本的来源（发布时存的快照）。旧版本没有快照时：是当前版本且草稿和它一致就用草稿，否则报错。 */
  releaseSourceDir(id: string, rid: string) {
    const r = rid === "current" ? this.pointer(id)?.current : rid
    if (!r || !this.releaseIds(id).includes(r)) throw new DsError("NOT_FOUND", `设计系统 ${id} 没有发布版本 ${rid}`, 404)
    const snap = path.join(this.dir(id), "releases", r, "source")
    if (existsSync(snap)) return { releaseId: r, dir: snap }
    if (existsSync(this.sourceDir(id)) && this.release(id, r).sourceHash === sourceHash(this.sourceDir(id))) return { releaseId: r, dir: this.sourceDir(id) }
    throw new DsError("SOURCE_MISSING", `版本 ${r} 发布时没有保存来源快照，重新发布一次后可用`, 404)
  }

  /**
   * 本机草稿发布用：用一整份来源替换草稿（整包），记一条改动。只要求没有结构或引用错误（和导入同一标准），
   * 不比较修订号——多位管理员各改各的本机草稿，以最后发布的为准。返回新修订号和变了的文件。
   */
  async replaceSource(id: string, from: string, summary: string) {
    if (!this.registry().systems[id]) throw new DsError("NOT_FOUND", `没有设计系统 ${id}`, 404)
    const result = validateSource(from)
    const hard = result.errors.filter((i) => REJECT_CODES.has(i.code))
    if (hard.length) throw new DsError("SOURCE_INVALID", `草稿有 ${hard.length} 个结构或引用错误：${hard.slice(0, 3).map((i) => i.message).join("；")}`, 422, { errors: hard })
    const sys = readJson<{ id: string }>(path.join(from, "system.json"))
    if (sys.id !== id) throw new DsError("SOURCE_ID_MISMATCH", `草稿里的 id 是 ${sys.id}，不是 ${id}`)
    return this.withSystem(id, async () => {
      const dir = this.dir(id)
      const changed = existsSync(this.sourceDir(id)) ? this.diffFiles(this.sourceDir(id), from) : ["*"]
      const draft = this.draft(id)
      if (!changed.length) return { revision: draft.revision, changed, errors: result.errors, warnings: result.warnings }
      const incoming = path.join(dir, "source.replacing")
      rmSync(incoming, { recursive: true, force: true })
      cpSync(from, incoming, { recursive: true })
      const old = path.join(dir, "source.old")
      rmSync(old, { recursive: true, force: true })
      if (existsSync(this.sourceDir(id))) renameSync(this.sourceDir(id), old)
      renameSync(incoming, this.sourceDir(id))
      rmSync(old, { recursive: true, force: true })
      rmSync(path.join(dir, "preview"), { recursive: true, force: true })
      draft.revision += 1
      draft.changes.push({ rev: draft.revision, at: now(), by: this.by, kind: "replace", target: { type: "system", id }, summary: summary.slice(0, 300) } as Change)
      draft.needsFix = needsFixOf(this.sourceDir(id), result.errors)
      writeJson(path.join(dir, "draft.json"), draft)
      return { revision: draft.revision, changed, errors: result.errors, warnings: result.warnings }
    })
  }

  /** Absolute path of a file under releases/<rid>/site (rid may be current or preview). */
  siteFile(id: string, rid: string, rel: string) {
    const r = rid === "current" ? this.pointer(id)?.current : rid
    if (!r) throw new DsError("NOT_PUBLISHED", `设计系统 ${id} 还没有发布`, 404)
    const base = r === "preview" ? path.join(this.dir(id), "preview", "site") : path.join(this.dir(id), "releases", r, "site")
    const p = path.resolve(base, rel)
    if (!p.startsWith(base + path.sep)) throw new DsError("NOT_FOUND", "路径不合法", 404)
    if (!existsSync(p) || !statSync(p).isFile()) throw new DsError("NOT_FOUND", `没有文件 ${rel}`, 404)
    return { path: p, immutable: r !== "preview" }
  }

  // ---------------------------------------------------------------- import (admin)
  /** Files that differ between two source folders (added, removed or changed), relative paths. */
  private diffFiles(a: string, b: string) {
    const list = (d: string): string[] => (existsSync(d) ? readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(d, path.join(e.parentPath ?? (e as unknown as { path: string }).path, e.name))) : [])
    const all = [...new Set([...list(a), ...list(b)])].sort()
    return all.filter((f) => !existsSync(path.join(a, f)) || !existsSync(path.join(b, f)) || !readFileSync(path.join(a, f)).equals(readFileSync(path.join(b, f))))
  }

  /**
   * Replace a design system's source with an imported one.
   * - structure / reference errors reject the import (IMPORT_INVALID); paradigm and render problems are imported and listed in draft.needsFix
   * - re-importing over a draft that was edited in Octo since the last import lists the files that would be overwritten and
   *   writes nothing unless confirm is given (IMPORT_OVERWRITE)
   * - with a package, the manifest, report, trace and a source snapshot are kept in imports/<time>/
   */
  async importSource(id: string, from: string, opts: { confirm?: boolean; name?: string; pkg?: { dir: string; manifest: unknown } } = {}) {
    this.need("admin")
    const result = validateSource(from)
    const hard = result.errors.filter((i) => REJECT_CODES.has(i.code))
    if (hard.length) throw new DsError("IMPORT_INVALID", `导入内容有 ${hard.length} 个结构或引用错误，没有导入`, 422, { errors: hard })
    const sys = readJson<{ id: string; name: string }>(path.join(from, "system.json"))
    if (sys.id !== id) throw new DsError("IMPORT_ID_MISMATCH", `导入内容的 id 是 ${sys.id}，不是 ${id}`)
    return this.withSystem(id, async () => {
      const dir = this.dir(id)
      const exists = existsSync(this.sourceDir(id))
      const draft = this.draft(id)
      const lastImport = Math.max(0, ...draft.changes.filter((c) => c.kind === "import").map((c) => c.rev))
      const edits = draft.changes.filter((c) => c.rev > lastImport && c.kind !== "import")
      const overwrote = exists && edits.length ? this.diffFiles(this.sourceDir(id), from) : []
      if (overwrote.length && !opts.confirm)
        throw new DsError("IMPORT_OVERWRITE", `草稿在上次导入后有 ${edits.length} 处修改，导入会覆盖 ${overwrote.length} 个文件；确认后再导入`, 409, { files: overwrote, edits: edits.map((c) => ({ rev: c.rev, by: c.by, summary: c.summary })) })
      const at = now()
      // record first (imports/ is read-only history), then swap the source
      let importId: string | undefined
      if (opts.pkg) {
        importId = at.replace(/[-:]/g, "").replace("T", "-").slice(0, 15)
        let rec = path.join(dir, "imports", importId)
        for (let n = 2; existsSync(rec); n++) rec = path.join(dir, "imports", `${importId}-${n}`)
        importId = path.basename(rec)
        cpSync(path.join(opts.pkg.dir, "manifest.json"), path.join(rec, "manifest.json"))
        cpSync(path.join(opts.pkg.dir, REPORT_FILE), path.join(rec, REPORT_FILE))
        if (existsSync(path.join(opts.pkg.dir, "trace"))) cpSync(path.join(opts.pkg.dir, "trace"), path.join(rec, "trace"), { recursive: true })
        cpSync(from, path.join(rec, "source"), { recursive: true })
        writeJson(path.join(rec, "result.json"), { at, by: this.by, errors: result.errors.length, warnings: result.warnings.length, overwrote })
      }
      const incoming = path.join(dir, "source.importing")
      rmSync(incoming, { recursive: true, force: true })
      cpSync(from, incoming, { recursive: true })
      if (exists) {
        const old = path.join(dir, "source.old")
        rmSync(old, { recursive: true, force: true })
        renameSync(this.sourceDir(id), old)
        renameSync(incoming, this.sourceDir(id))
        rmSync(old, { recursive: true, force: true })
      } else renameSync(incoming, this.sourceDir(id))
      // 草稿预览是按旧内容生成的：作废它，打开网站时按新内容重建（否则重新导入后网站还是旧样子，如新加的 Pattern 不显示）
      rmSync(path.join(dir, "preview"), { recursive: true, force: true })
      draft.revision += 1
      draft.changes.push({ rev: draft.revision, at, by: this.by, kind: "import", target: { type: "system", id }, summary: `导入${importId ? ` ${importId}` : ""}（${result.errors.length} 个待修复、${result.warnings.length} 个提醒）`, ...(overwrote.length ? { overwrote } : {}) } as Change)
      draft.needsFix = needsFixOf(this.sourceDir(id), result.errors)
      writeJson(path.join(dir, "draft.json"), draft)
      await this.withStore(() => {
        const reg = this.registry()
        reg.systems[id] = { ...(reg.systems[id] ?? { status: "unpublished", current: null, skillName: skillNameOf(id) }), name: opts.name ?? sys.name, lastImport: at }
        if (!reg.default) reg.default = id
        writeJson(path.join(this.root, "registry.json"), reg)
      })
      return { ok: true, systemId: id, revision: draft.revision, importId: importId ?? null, needsFix: Object.keys(draft.needsFix), errors: result.errors, warnings: result.warnings, overwrote }
    })
  }

  /** Import an octo-dsimport/1 package (folder or zip) after the back-office checks of spec §10. */
  async importPackage(pkgPath: string, opts: { confirm?: boolean } = {}) {
    this.need("admin")
    const { dir, cleanup } = openPackage(pkgPath)
    try {
      const c = checkPackage(dir)
      if (!c.ok) throw new DsError(c.rejected[0].code, c.rejected[0].message, 422, { rejected: c.rejected })
      return await this.importSource(c.manifest!.system.id, path.join(dir, "source"), { confirm: opts.confirm, name: c.manifest!.system.name, pkg: { dir, manifest: c.manifest } })
    } finally {
      cleanup()
    }
  }

  /** Browser render check of every component in a source folder (same check as publishing). */
  private async renderAll(dir: string): Promise<Issue[]> {
    const source = loadSource(dir)
    try {
      return await (this.options.render ? this.options.render(source) : renderChecks(source, source.components.map((c) => c.data)))
    } catch (e) {
      return [{ code: "RENDER_SKIPPED", level: "warning", file: "", path: "", message: `浏览器渲染检查没有完成：${(e as Error).message}` }]
    }
  }

  // ---------------------------------------------------------------- W13 back office: inspect before import, listing
  /**
   * Back-office check of a package without importing: package checks, validation, what an import would overwrite,
   * and a read-only preview (the package's site built into .inspect/<id>/site).
   */
  async inspectPackage(pkgPath: string) {
    this.need("admin")
    const { dir, cleanup } = openPackage(pkgPath)
    try {
      const c = checkPackage(dir)
      const m = c.manifest
      // 发布前的浏览器渲染检查提前到导入检查：有问题列为待修复，不必等到发布才发现
      const rendered = c.ok ? await this.renderAll(path.join(dir, "source")) : []
      const errors = [...(c.validation?.errors ?? []), ...rendered.filter((i) => i.level === "error")]
      const base = { ok: c.ok, rejected: c.rejected, errors, warnings: [...(c.validation?.warnings ?? []), ...rendered.filter((i) => i.level !== "error")], manifest: m ?? null }
      if (!m) return { ...base, target: null, stats: null, previewId: null, components: [] }
      const id = m.system.id
      const src = path.join(dir, "source")
      const exists = existsSync(this.sourceDir(id))
      const reg = this.registry().systems[id]
      let overwrite: { edits: { rev: number; by: string; summary?: string }[]; files: string[] } | null = null
      let changedFiles = 0
      if (exists) {
        const draft = this.draft(id)
        const lastImport = Math.max(0, ...draft.changes.filter((x) => x.kind === "import").map((x) => x.rev))
        const edits = draft.changes.filter((x) => x.rev > lastImport && x.kind !== "import")
        const files = this.diffFiles(this.sourceDir(id), src)
        changedFiles = files.length
        if (edits.length && files.length) overwrite = { edits: edits.map((x) => ({ rev: x.rev, by: x.by, summary: x.summary })), files }
      }
      const tokens = readJson<{ tokens?: Record<string, unknown> }>(path.join(src, "tokens.json"), {})
      const stats = { components: m.components.length, patterns: m.patterns.length, tokens: Object.keys(tokens.tokens ?? {}).length, needsFix: new Set(errors.map((i) => i.file)).size }
      const target = { id, name: m.system.name, exists, status: reg?.status ?? null, version: reg?.current ? this.release(id, reg.current).version : null, changedFiles, overwrite }
      if (!c.ok) return { ...base, target, stats, previewId: null, components: [] }
      const previewId = createHash("sha256").update(String(m.contentHash) + KIT_VERSION_TAG).digest("hex").slice(0, 16)
      const pdir = path.join(this.root, ".inspect", previewId)
      if (!existsSync(path.join(pdir, "site", "components", "index.json"))) {
        const b = build(loadSource(src), { version: "0.0.0-preview" })
        writeTree(pdir, b.files)
      }
      const ix = readJson<{ items: string[] }>(path.join(pdir, "site", "components", "index.json"), { items: [] })
      const components = ix.items.map((rel) => {
        const spec = readJson<{ id: string; name: string; title: string; group: string; summary?: string; status?: string }>(path.join(pdir, "site", "components", rel), { id: "", name: "", title: "", group: "" })
        const folder = path.dirname(rel)
        const html = readdirSync(path.join(pdir, "site", "components", folder)).find((f) => f.endsWith(".html"))
        return { id: spec.id, name: spec.title, enName: spec.name, group: spec.group, summary: spec.summary ?? "", status: spec.status ?? "stable", preview: html ? `components/${folder}/${html}` : null }
      })
      return { ...base, target, stats, previewId, components }
    } finally {
      cleanup()
    }
  }

  /** A file of an inspected package's preview site. */
  inspectFile(previewId: string, rel: string) {
    if (!/^[0-9a-f]{16}$/.test(previewId)) throw new DsError("NOT_FOUND", "没有这个预览", 404)
    const base = path.join(this.root, ".inspect", previewId, "site")
    const p = path.resolve(base, rel)
    if (!p.startsWith(base + path.sep) || !existsSync(p) || !statSync(p).isFile()) throw new DsError("NOT_FOUND", `预览里没有 ${rel}`, 404)
    return p
  }

  /** Listing in the back office: name, author, description, enabled, admins. */
  async updateListing(id: string, patch: { name?: string; author?: string; description?: string; enabled?: boolean; admins?: string[]; default?: boolean }) {
    this.need("admin")
    return this.withStore(() => {
      const reg = this.registry()
      const e = reg.systems[id]
      if (!e) throw new DsError("NOT_FOUND", `没有设计系统 ${id}`, 404)
      if (patch.name !== undefined) { if (!patch.name.trim()) throw new DsError("SCHEMA_INVALID", "名称不能为空"); e.name = patch.name.trim().slice(0, 60) }
      if (patch.author !== undefined) e.author = patch.author.trim().slice(0, 60)
      if (patch.description !== undefined) e.description = patch.description.trim().slice(0, 200)
      if (patch.admins !== undefined) e.admins = [...new Set(patch.admins.map((x) => String(x).trim()).filter(Boolean))].slice(0, 50)
      if (patch.enabled === false) e.status = "disabled"
      if (patch.enabled === true && e.status === "disabled") e.status = e.current ? "published" : "unpublished"
      if (patch.default === true) reg.default = id
      if (patch.default === false && reg.default === id) reg.default = Object.keys(reg.systems).find((x) => x !== id && reg.systems[x].status !== "disabled") ?? null
      if (e.status === "disabled" && reg.default === id) reg.default = Object.keys(reg.systems).find((x) => x !== id && reg.systems[x].status !== "disabled") ?? null
      // 停用时默认被让出去；重新启用时如果仓库没有默认（例如它是唯一的设计系统），把默认还给它
      if (patch.enabled === true && e.status !== "disabled" && !reg.default) reg.default = id
      e.updatedAt = now()
      writeJson(path.join(this.root, "registry.json"), reg)
      return { ok: true, system: { id, ...e, default: reg.default === id } }
    })
  }

  /**
   * 删除设计系统（管理后台）：从登记表里去掉，会话绑定一并清掉；默认被删时让给另一个启用中的。
   * 文件不直接删：整个目录（来源、草稿、发布版本、导入记录）移到仓库外的 <root>/../ds-trash/<id>-<时间>/，误删时可以手工找回。
   */
  async deleteSystem(id: string) {
    this.need("admin")
    const dir = this.dir(id)
    return this.withStore(() => {
      const reg = this.registry()
      const e = reg.systems[id]
      if (!e) throw new DsError("NOT_FOUND", `没有设计系统 ${id}`, 404)
      // 同时拿这个设计系统的锁：正在导入、发布时等它做完（超时报「正被写入」）
      return withLock(this.sysLock(id), this.role, () => this.removeSystem(id, reg, e.name, dir))
    })
  }
  private removeSystem(id: string, reg: Registry, name: string, dir: string) {
    delete reg.systems[id]
    if (reg.default === id) reg.default = Object.keys(reg.systems).find((x) => reg.systems[x].status !== "disabled") ?? null
    writeJson(path.join(this.root, "registry.json"), reg)
    const bFile = path.join(this.root, "bindings.json")
    if (existsSync(bFile)) {
      const b = readJson<Bindings>(bFile, { $schema: "octo-ds-bindings/1", sessions: {} })
      let touched = false
      for (const s of Object.values(b.sessions)) if (s[id]) { delete s[id]; touched = true }
      if (touched) writeJson(bFile, b)
    }
    let trash: string | null = null
    if (existsSync(dir)) {
      const trashRoot = path.join(this.root, "..", "ds-trash")
      mkdirSync(trashRoot, { recursive: true })
      trash = path.join(trashRoot, `${id}-${now().replace(/[:.]/g, "-")}`)
      renameSync(dir, trash)
      rmSync(path.join(trash, ".lock"), { force: true })
    }
    return { ok: true, id, name, trash }
  }

  /** Cover image (png / jpg / webp, at most 2 MB), stored as <id>/cover.<ext>. */
  async setCover(id: string, bytes: Buffer, type: string) {
    this.need("admin")
    const ext = /png/.test(type) ? "png" : /jpe?g/.test(type) ? "jpg" : /webp/.test(type) ? "webp" : null
    if (!ext) throw new DsError("SCHEMA_INVALID", "封面只支持 PNG、JPG、WebP")
    if (bytes.length > 2 * 1024 * 1024) throw new DsError("SCHEMA_INVALID", "封面不能超过 2 MB")
    const sig = ext === "png" ? bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) : ext === "jpg" ? bytes[0] === 0xff && bytes[1] === 0xd8 : bytes.subarray(8, 12).toString() === "WEBP"
    if (!sig) throw new DsError("SCHEMA_INVALID", "文件内容和图片格式不符")
    if (!this.registry().systems[id]) throw new DsError("NOT_FOUND", `没有设计系统 ${id}`, 404)
    for (const x of ["png", "jpg", "webp"]) rmSync(path.join(this.dir(id), `cover.${x}`), { force: true })
    writeAtomic(path.join(this.dir(id), `cover.${ext}`), bytes)
    return this.withStore(() => {
      const reg = this.registry()
      reg.systems[id].cover = `cover.${ext}`
      reg.systems[id].updatedAt = now()
      writeJson(path.join(this.root, "registry.json"), reg)
      return { ok: true, cover: `cover.${ext}` }
    })
  }

  coverFile(id: string) {
    const c = this.registry().systems[id]?.cover
    const p = c ? path.join(this.dir(id), c) : ""
    if (!c || !existsSync(p)) throw new DsError("NOT_FOUND", "还没有封面", 404)
    return p
  }

  imports(id: string) {
    const d = path.join(this.dir(id), "imports")
    return existsSync(d) ? readdirSync(d).sort().map((x) => ({ importId: x, ...readJson<object>(path.join(d, x, "result.json"), {}), manifest: readJson<object>(path.join(d, x, "manifest.json"), {}) })) : []
  }
}

/** Run the release's own check.mjs over every snippet page and skeleton. */
export function agentSelfCheck(releaseDir: string) {
  const agent = path.join(releaseDir, "agent")
  const pages = [
    ...readdirSafe(path.join(agent, "components")).map((d) => path.join(agent, "components", d, "snippets.html")),
    ...readdirSafe(path.join(agent, "patterns")).map((d) => path.join(agent, "patterns", d, "template.html")),
  ].filter(existsSync)
  if (!pages.length) return { ok: true, summary: "没有片段页", output: "" }
  const runner = spawnSync("node", ["--version"]).status === 0 ? "node" : process.execPath
  // 片段页、骨架只查样式和关联：排版检查要开浏览器，是给生成出来的页面用的，发布时不跑
  const r = spawnSync(runner, [path.join(agent, "scripts/check.mjs"), ...pages], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: { ...process.env, DS_CHECK_LAYOUT: "0" } })
  const failed = (r.stdout.match(/错误 [1-9]\d* 个/g) ?? []).length
  return { ok: r.status === 0, summary: `${pages.length} 页，${failed} 页有错误`, output: r.status === 0 ? "" : r.stdout.slice(0, 4000) }
}
const readdirSafe = (d: string) => (existsSync(d) ? readdirSync(d).filter((x) => statSync(path.join(d, x)).isDirectory()).sort() : [])
