// 本机草稿（12-09 用户定：草稿放在管理员自己的电脑上，发布后才对所有人生效，多位管理员以最后发布的为准）。
//
// 准据在本机：Octo 的本机草稿目录（<Octo 配置目录>/workspaces/design-system/<id>/files/），表单编辑和 Agent 编辑都改这一份。
// 服务端只做"临时工作区"：每人每个设计系统一份，放在 <数据目录>/local-drafts/<工号摘要>/ds-store/<id>/，
// 内容来自本机上传，用来复用现有的表单编辑、校验、试构建、网站预览代码；随时可以丢掉，下次打开时再从本机上传。
//   · 工作区是一个只含这个设计系统的小仓库：registry.json 只登记它；releases/ 链接到正式仓库（网站上的版本记录照常显示）；
//     ds-kit/ 链接到正式的工具包目录（网站外壳缓存共用）。
//   · 不走 MySQL 事务（不是正式仓库），不写操作记录。
//   · 发布：把工作区的来源整包替换进正式仓库的草稿（Store.replaceSource，不比修订号），再按正式流程发布。
import { createHash } from "node:crypto"
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { DesignSystemStore, DsHttpError, type Kit, type Logger, type RenderIssue, type RenderSource } from "./design-system-store"

export type LocalFiles = Record<string, string> // 相对路径 → base64

const MAX_FILES = 2000
const MAX_BYTES = 32 * 1024 * 1024

/** 来源内容摘要：按相对路径排序后逐个文件哈希（和本机、脚本用同一算法，判断是否需要重新上传） */
export function filesHash(files: Record<string, Buffer>) {
  const h = createHash("sha256")
  for (const p of Object.keys(files).sort()) h.update(p).update("\0").update(createHash("sha256").update(files[p]).digest("hex")).update("\n")
  return h.digest("hex")
}

export function readFiles(dir: string): Record<string, Buffer> {
  const out: Record<string, Buffer> = {}
  const walk = (rel: string) => {
    for (const name of readdirSync(join(dir, rel))) {
      const r = rel ? `${rel}/${name}` : name
      const st = lstatSync(join(dir, r))
      if (st.isDirectory()) walk(r)
      else if (st.isFile()) out[r] = readFileSync(join(dir, r))
    }
  }
  if (existsSync(dir)) walk("")
  return out
}

/** 校验上传的文件表并解码：相对路径、不越界、数量和大小有上限 */
export function decodeFiles(files: unknown): Record<string, Buffer> {
  if (!files || typeof files !== "object" || Array.isArray(files)) throw new DsHttpError("需要 files：{ 相对路径: base64 内容 }")
  const entries = Object.entries(files as Record<string, unknown>)
  if (!entries.length) throw new DsHttpError("草稿是空的")
  if (entries.length > MAX_FILES) throw new DsHttpError(`草稿文件太多（${entries.length} 个，上限 ${MAX_FILES}）`)
  let total = 0
  const out: Record<string, Buffer> = {}
  for (const [p, b64] of entries) {
    const norm = p.replace(/\\/g, "/")
    if (typeof b64 !== "string" || !norm || norm.startsWith("/") || /^[a-zA-Z]:/.test(norm) || norm.split("/").some((s) => !s || s === "." || s === ".."))
      throw new DsHttpError(`草稿里的文件路径不合法：${p}`)
    const buf = Buffer.from(b64, "base64")
    total += buf.length
    if (total > MAX_BYTES) throw new DsHttpError("草稿太大（上限 32MB）")
    out[norm] = buf
  }
  if (!out["system.json"]) throw new DsHttpError("草稿缺少 system.json，不是设计系统来源")
  return out
}

export const encodeFiles = (files: Record<string, Buffer>): LocalFiles => Object.fromEntries(Object.entries(files).map(([p, b]) => [p, b.toString("base64")]))

function writeFiles(dir: string, files: Record<string, Buffer>) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const base = resolve(dir)
  for (const [p, buf] of Object.entries(files)) {
    const abs = resolve(base, p)
    if (!abs.startsWith(base + sep)) throw new DsHttpError(`草稿里的文件路径不合法：${p}`)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, buf)
  }
}

type MainStore = {
  root: string
  registry: () => { systems: Record<string, Record<string, unknown>> }
  draft: (id: string) => { revision: number }
  pointer: (id: string) => { current: string } | undefined
  sourceDir: (id: string) => string
  releaseSourceDir: (id: string, rid: string) => { releaseId: string; dir: string }
  replaceSource: (id: string, from: string, summary: string) => Promise<{ revision: number; changed: string[] }>
}

export class LocalDrafts {
  constructor(
    private kit: Kit,
    private dataDir: string,
    private resourcesKit: string,
    private log: Logger,
    private render?: (source: RenderSource) => Promise<RenderIssue[]>,
  ) {}

  /** 这个人的工作区（作为 DesignSystemStore 的 configDir） */
  private home(employeeId: string) {
    return join(this.dataDir, "local-drafts", createHash("sha256").update(employeeId).digest("hex").slice(0, 24))
  }
  private storeRoot = (employeeId: string) => join(this.home(employeeId), "ds-store")
  private sysDir = (employeeId: string, id: string) => join(this.storeRoot(employeeId), id)
  private meta = (employeeId: string, id: string) => join(this.sysDir(employeeId, id), "local-draft.json")

  has(employeeId: string, id: string) {
    return existsSync(this.meta(employeeId, id)) && existsSync(join(this.sysDir(employeeId, id), "source", "system.json"))
  }

  /** 表单编辑、网站预览用的实例（和正式仓库同一套代码，只是指向工作区） */
  service(employeeId: string, canManage: (id?: string) => boolean) {
    return new DesignSystemStore(this.kit, this.home(employeeId), this.resourcesKit, this.log, this.render, { by: employeeId, canManage, installSkills: false })
  }

  /** 发布版本的来源（本机还没有草稿时，从这里开始改） */
  base(main: MainStore, id: string) {
    const cur = main.pointer(id)?.current
    if (cur) {
      const { releaseId, dir } = main.releaseSourceDir(id, cur)
      return { baseRelease: releaseId, files: readFiles(dir) }
    }
    // 还没发布过：从服务端草稿（导入的内容）开始
    if (!existsSync(join(main.sourceDir(id), "system.json"))) throw new DsHttpError("这个设计系统还没有内容", 404)
    return { baseRelease: null, files: readFiles(main.sourceDir(id)) }
  }

  /** 把本机草稿放进工作区。内容和工作区里的一样就不动（保留修订号，网站不用刷新） */
  load(main: MainStore, employeeId: string, id: string, files: Record<string, Buffer>, baseRelease: string | null) {
    const entry = main.registry().systems[id]
    if (!entry) throw new DsHttpError("找不到这个设计系统", 404)
    const hash = filesHash(files)
    const sys = JSON.parse(files["system.json"].toString("utf8") || "{}") as { id?: string }
    if (sys.id !== id) throw new DsHttpError(`草稿里的 id 是 ${sys.id ?? "（空）"}，不是 ${id}`)
    const root = this.storeRoot(employeeId)
    const dir = this.sysDir(employeeId, id)
    mkdirSync(dir, { recursive: true })
    // 工具包目录、版本记录：链接到正式的（只读用）
    const link = (target: string, at: string) => {
      if (!existsSync(target)) return
      try { if (lstatSync(at).isSymbolicLink()) return } catch {}
      rmSync(at, { recursive: true, force: true })
      symlinkSync(relative(dirname(at), target), at, "dir")
    }
    link(join(this.dataDir, "ds-kit"), join(this.home(employeeId), "ds-kit"))
    link(join(main.root, id, "releases"), join(dir, "releases"))
    const ptr = join(main.root, id, "pointer.json")
    if (existsSync(ptr)) cpSync(ptr, join(dir, "pointer.json"))
    else rmSync(join(dir, "pointer.json"), { force: true })
    // 登记表只放这一个设计系统（其他人的、其他设计系统的都看不到）
    const regFile = join(root, "registry.json")
    const reg = existsSync(regFile) ? JSON.parse(readFileSync(regFile, "utf8")) : { $schema: "octo-ds-registry/1", default: null, systems: {} }
    reg.systems[id] = { ...entry }
    writeFileSync(regFile, JSON.stringify(reg, null, 2) + "\n")
    const old = existsSync(this.meta(employeeId, id)) ? (JSON.parse(readFileSync(this.meta(employeeId, id), "utf8")) as { hash?: string }) : {}
    if (old.hash === hash && existsSync(join(dir, "source", "system.json")) && filesHash(readFiles(join(dir, "source"))) === hash) {
      // 内容没变，只是基准版本变了（例如刚发布）：只记新的基准
      if ((old as { baseRelease?: string | null }).baseRelease !== baseRelease) {
        writeFileSync(this.meta(employeeId, id), JSON.stringify({ ...old, baseRelease }, null, 2) + "\n")
        const df = join(dir, "draft.json")
        try { writeFileSync(df, JSON.stringify({ ...JSON.parse(readFileSync(df, "utf8")), baseRelease }, null, 2) + "\n") } catch {}
      }
      return { hash, reloaded: false, revision: this.draftRevision(employeeId, id) }
    }
    writeFiles(join(dir, "source"), files)
    rmSync(join(dir, "preview"), { recursive: true, force: true })
    writeFileSync(join(dir, "draft.json"), JSON.stringify({ $schema: "octo-ds-draft/1", revision: 0, baseRelease, changes: [], needsFix: {}, pending: [] }, null, 2) + "\n")
    writeFileSync(this.meta(employeeId, id), JSON.stringify({ hash, baseRelease, loadedAt: new Date().toISOString() }, null, 2) + "\n")
    return { hash, reloaded: true, revision: 0 }
  }

  private draftRevision(employeeId: string, id: string) {
    try { return (JSON.parse(readFileSync(join(this.sysDir(employeeId, id), "draft.json"), "utf8")) as { revision: number }).revision } catch { return 0 }
  }

  /** 工作区里的当前来源（表单改过之后，网页取回来写回本机） */
  files(employeeId: string, id: string) {
    if (!this.has(employeeId, id)) throw new DsHttpError("服务端没有你的这份草稿，请重新打开设计系统页", 404)
    const files = readFiles(join(this.sysDir(employeeId, id), "source"))
    const hash = filesHash(files)
    // 记下新摘要：本机写回同样内容后再上传时不必重建
    const m = JSON.parse(readFileSync(this.meta(employeeId, id), "utf8")) as Record<string, unknown>
    writeFileSync(this.meta(employeeId, id), JSON.stringify({ ...m, hash }, null, 2) + "\n")
    return { hash, baseRelease: (m.baseRelease as string | null) ?? null, revision: this.draftRevision(employeeId, id), files }
  }

  /** 校验工作区里的来源（整包） */
  validate(employeeId: string, id: string) {
    const k = this.kit as unknown as { validateSource: (dir: string) => { ok: boolean; errors: RenderIssue[]; warnings: RenderIssue[] } }
    return k.validateSource(join(this.sysDir(employeeId, id), "source"))
  }

  /** 发布：工作区来源整包替换正式草稿 */
  async replaceMain(main: MainStore, employeeId: string, id: string, note: string) {
    if (!this.has(employeeId, id)) throw new DsHttpError("服务端没有你的这份草稿，请重新打开设计系统页", 404)
    return main.replaceSource(id, join(this.sysDir(employeeId, id), "source"), `本机草稿发布${note ? `：${note}` : ""}`)
  }

  discard(employeeId: string, id: string) {
    rmSync(this.sysDir(employeeId, id), { recursive: true, force: true })
  }
}
