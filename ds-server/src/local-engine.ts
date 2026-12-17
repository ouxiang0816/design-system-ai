// 本机编辑引擎（12-11 用户定：编辑期间只碰本机文件，只有点「发布」才和服务端通信）。
// 随编辑数据包下发（GET /api/ws/<id>/edit-package），放在会话工作目录的 ds-draft-<id>/ 里：
//   files/            设计系统来源（准据：Agent、可视化面板改的都是这里）
//   meta.json         { id, baseRelease, baseHash, registry }：从哪个发布版本开始改的、登记信息
//   edit.html         编辑页（设计系统网站外壳，服务端生成；本引擎按本机草稿模式打开）
//   preview.html      只读预览页（同一个外壳，不带编辑参数打开时只读）
//   engine/           本引擎（ds-local.mjs）和工具包（ds-kit-lib.mjs）
//   .local/           引擎的工作目录（可随时删掉，下次启动重建）
// 用法：
//   node engine/ds-local.mjs serve --server <后台地址> [--port 0]   起本机服务，打印一行 {"port":N}
//   node engine/ds-local.mjs check                                   校验来源并生成预览（Agent 改完用）
// 网站外壳不改：它照常请求 /ws/<id>/local/<工号>/…（页面、预览数据）和 /api/ws/<id>/…（状态、表单编辑、发布）。
//   本机处理：页面、预览数据、状态、表单编辑、结构修改；发布 = 把 files/ 整包交给后台按正式流程发布。
//   其余接口（预览打点、回滚、Pixso）原样转给后台。
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import http from "node:http"
import { dirname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { DesignSystemStore, DsHttpError, loadKit, type Kit } from "./design-system-store"
import { encodeFiles, filesHash, readFiles } from "./local-draft"

type Meta = { id: string; baseRelease: string | null; baseHash: string; registry: Record<string, unknown> }
const quiet = { log() {}, warn: (...a: unknown[]) => console.error(...a), error: (...a: unknown[]) => console.error(...a) }

function writeTree(dir: string, files: Record<string, Buffer>) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const base = resolve(dir)
  for (const [p, buf] of Object.entries(files)) {
    const abs = resolve(base, p)
    if (!abs.startsWith(base + sep)) throw new DsHttpError(`文件路径不合法：${p}`)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, buf)
  }
}

export class LocalEngine {
  readonly meta: Meta
  private ds: DesignSystemStore
  /** files/ 和引擎工作区最近一次一致时的摘要 */
  private synced = ""
  constructor(readonly dir: string, kit: Kit, private canManage: () => boolean = () => true) {
    this.meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as Meta
    if (!/^[a-z][a-z0-9-]*$/.test(this.meta.id ?? "")) throw new Error("meta.json 里没有设计系统 id")
    this.ds = new DesignSystemStore(kit, join(dir, ".local"), join(dir, "engine"), quiet, undefined, { by: "local", canManage: () => this.canManage(), installSkills: false })
  }
  get id() { return this.meta.id }
  private sys = () => join(this.dir, ".local", "ds-store", this.id)
  private draftFile = () => join(this.sys(), "draft.json")
  private revision() { try { return (JSON.parse(readFileSync(this.draftFile(), "utf8")) as { revision: number }).revision } catch { return 0 } }

  /** files/ 被别处（Agent）改了：整份放进引擎工作区，修订号 +1（网站据此刷新） */
  syncIn() {
    const files = readFiles(join(this.dir, "files"))
    if (!files["system.json"]) throw new DsHttpError("会话目录里的草稿缺少 system.json，请重新打开编辑", 409)
    let sid: unknown
    try { sid = (JSON.parse(files["system.json"].toString("utf8")) as { id?: unknown }).id } catch { throw new DsHttpError("草稿里的 system.json 不是合法的 JSON", 422) }
    if (sid !== this.id) throw new DsHttpError(`草稿里的 id 是 ${String(sid ?? "（空）")}，不是 ${this.id}`, 422)
    const hash = filesHash(files)
    if (hash === this.synced && existsSync(join(this.sys(), "source", "system.json"))) return false
    const root = join(this.dir, ".local", "ds-store")
    mkdirSync(this.sys(), { recursive: true })
    writeFileSync(join(root, "registry.json"), JSON.stringify({ $schema: "octo-ds-registry/1", default: null, systems: { [this.id]: this.meta.registry } }, null, 2) + "\n")
    if (existsSync(join(this.sys(), "source")) && filesHash(readFiles(join(this.sys(), "source"))) === hash) { this.synced = hash; return false }
    const rev = existsSync(this.draftFile()) ? this.revision() + 1 : 0
    writeTree(join(this.sys(), "source"), files)
    rmSync(join(this.sys(), "preview"), { recursive: true, force: true })
    writeFileSync(this.draftFile(), JSON.stringify({ $schema: "octo-ds-draft/1", revision: rev, baseRelease: this.meta.baseRelease, changes: [], needsFix: {}, pending: [] }, null, 2) + "\n")
    this.synced = hash
    return true
  }
  /** 网站表单改了引擎工作区：写回 files/ */
  syncOut() {
    const files = readFiles(join(this.sys(), "source"))
    const hash = filesHash(files)
    if (hash === this.synced) return
    const tmp = join(this.dir, `files.writing-${process.pid}`)
    writeTree(tmp, files)
    rmSync(join(this.dir, "files"), { recursive: true, force: true })
    cpSync(tmp, join(this.dir, "files"), { recursive: true })
    rmSync(tmp, { recursive: true, force: true })
    this.synced = hash
  }
  unpublished() { return filesHash(readFiles(join(this.dir, "files"))) !== this.meta.baseHash }
  sourceFiles() { return readFiles(join(this.dir, "files")) }
  /** 发布成功后：草稿就是刚发布的版本 */
  published(releaseId: string | null) {
    Object.assign(this.meta, { baseRelease: releaseId, baseHash: filesHash(this.sourceFiles()) })
    writeFileSync(join(this.dir, "meta.json"), JSON.stringify(this.meta, null, 2) + "\n")
  }

  state() { this.syncIn(); return this.ds.state(this.id) }
  draftData() { this.syncIn(); return this.ds.draftData(this.id) }
  async siteData() { this.syncIn(); return this.ds.siteData(this.id) }
  async edits(body: Parameters<DesignSystemStore["saveEdits"]>[1]) { this.syncIn(); try { return await this.ds.saveEdits(this.id, body) } finally { this.syncOut() } }
  async mappings(body: Parameters<DesignSystemStore["saveDraft"]>[1]) { this.syncIn(); try { return await this.ds.saveDraft(this.id, body) } finally { this.syncOut() } }
  async structural(body: Parameters<DesignSystemStore["structural"]>[1]) { this.syncIn(); try { return await this.ds.structural(this.id, body) } finally { this.syncOut() } }
  /** 校验 + 生成预览（Agent 改完用） */
  async check() {
    this.syncIn()
    const k = this.ds.kit as unknown as { validateSource: (dir: string) => { ok: boolean; errors: unknown[]; warnings: unknown[] } }
    const v = k.validateSource(join(this.sys(), "source"))
    let built = false, buildError: string | undefined
    if (v.ok) {
      try { await this.ds.siteData(this.id); built = true } catch (e) { buildError = (e as Error).message }
    }
    return { ok: v.ok && built, errors: v.errors, warnings: v.warnings, built, ...(buildError ? { buildError } : {}) }
  }
}

// ---------------------------------------------------------------- 本机服务
const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".json": "application/json; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2" }
function send(res: http.ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" })
  res.end(JSON.stringify(value))
}
function sendFile(res: http.ServerResponse, root: string, rel: string) {
  const base = resolve(root), file = resolve(base, rel)
  if (file !== base && !file.startsWith(base + sep)) throw new DsHttpError("无效路径", 400)
  if (!existsSync(file)) throw new DsHttpError("文件不存在", 404)
  res.writeHead(200, { "content-type": MIME[file.slice(file.lastIndexOf(".")).toLowerCase()] ?? "application/octet-stream", "cache-control": "no-store" })
  res.end(readFileSync(file))
}
const readBody = (req: http.IncomingMessage) => new Promise<Buffer>((done, fail) => { const c: Buffer[] = []; req.on("data", (x: Buffer) => c.push(x)); req.on("end", () => done(Buffer.concat(c))); req.on("error", fail) })
const json = async (req: http.IncomingMessage) => JSON.parse((await readBody(req)).toString("utf8") || "{}") as Record<string, unknown>

export async function serve(engine: LocalEngine, opts: { server: string; port?: number; host?: string }) {
  const server = opts.server.replace(/\/+$/, "")
  const id = engine.id
  /** 转给后台（带上原来的查询串：account、name） */
  const remote = async (path: string, search: string, init: { method?: string; body?: Buffer | string; local?: boolean } = {}) => {
    const r = await fetch(`${server}${path}${search}`, { method: init.method ?? "GET", headers: { "content-type": "application/json", ...(init.local ? { "x-ds-draft": "local" } : {}) }, body: init.body as BodyInit | undefined })
    const text = await r.text()
    let j: unknown
    try { j = JSON.parse(text) } catch { j = { error: text.slice(0, 300) || `后台请求失败（${r.status}）` } }
    return { status: r.status, json: j as Record<string, unknown> }
  }
  /** 本机状态 + 后台的版本记录、作者、预览数（后台连不上时只显示本机部分） */
  const state = async (search: string) => {
    const local = await engine.state() as Record<string, unknown>
    const r = await remote(`/api/ws/${encodeURIComponent(id)}/state`, search).catch(() => undefined)
    const rs = r && r.status === 200 ? r.json : undefined
    return {
      ...local,
      ...(rs ? { version: rs.version, nextVersion: rs.nextVersion, releases: rs.releases, publishedMappings: rs.publishedMappings, authors: rs.authors, views: rs.views, people: rs.people, manageable: rs.manageable, author: rs.author ?? local.author } : { releases: [] }),
      unpublished: engine.unpublished(),
    }
  }
  const handle = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost")
    const path = decodeURIComponent(url.pathname), method = req.method ?? "GET"
    const page = path.match(/^\/ws\/([\w-]+)\/local\/[A-Za-z0-9_-]{0,64}\/?(.*)$/)
    if (page && method === "GET") {
      if (page[1] !== id) throw new DsHttpError("不是这个会话的设计系统", 404)
      if (!page[2] || page[2] === "index.html") return sendFile(res, engine.dir, "edit.html")
      if (page[2].startsWith("data/")) return sendFile(res, await engine.siteData(), page[2].slice(5))
      throw new DsHttpError("文件不存在", 404)
    }
    if (path === "/preview.html" || path === "/edit.html") return sendFile(res, engine.dir, path.slice(1))
    // 组件库取数脚本：不放进草稿目录，每次转给后台取（内网在后台替换后，本机编辑页马上用新的）
    if (path === "/fetch-subscribe.js" && method === "GET") {
      const r = await fetch(`${server}/fetch-subscribe.js`)
      if (!r.ok) throw new DsHttpError(`后台没有 fetch-subscribe.js（${r.status}）`, r.status === 404 ? 404 : 502)
      res.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" })
      return res.end(Buffer.from(await r.arrayBuffer()))
    }
    const api = path.match(/^\/api\/ws\/([\w-]+)\/(state|draft|edits|structure|publish)$/)
    if (api && api[1] === id) {
      const op = api[2]
      if (op === "state" && method === "GET") return send(res, 200, await state(url.search))
      if (op === "state" && method === "PUT") { await engine.mappings(await json(req) as never); return send(res, 200, await state(url.search)) }
      if (op === "draft" && method === "GET") return send(res, 200, { ...(await engine.draftData() as object), ...(await state(url.search)) })
      if (op === "edits" && method === "PUT") { await engine.edits(await json(req) as never); return send(res, 200, await state(url.search)) }
      if (op === "structure" && method === "POST") { await engine.structural(await json(req) as never); return send(res, 200, await state(url.search)) }
      if (op === "publish" && method === "POST") {
        const b = await json(req)
        const r = await remote(`/api/ws/${encodeURIComponent(id)}/local-draft/publish`, url.search, { method: "POST", body: JSON.stringify({ files: encodeFiles(engine.sourceFiles()), baseRelease: engine.meta.baseRelease, note: String(b.note ?? "") }) })
        if (r.status !== 200) return send(res, r.status, r.json)
        const st = r.json.state as { releases?: { releaseId: string; current?: boolean }[] } | undefined
        engine.published(st?.releases?.find((x) => x.current)?.releaseId ?? engine.meta.baseRelease)
        return send(res, 200, { ...r.json, state: await state(url.search), localDraftReset: true })
      }
    }
    // 其余接口（预览打点、回滚、Pixso、人员）原样转给后台
    if (path.startsWith("/api/")) {
      const r = await remote(path, url.search, { method, body: method === "GET" || method === "HEAD" ? undefined : await readBody(req), local: req.headers["x-ds-draft"] === "local" })
      return send(res, r.status, r.json)
    }
    throw new DsHttpError("接口不存在", 404)
  }
  const srv = http.createServer((req, res) =>
    handle(req, res).catch((e: Error & { status?: number }) => {
      const status = e instanceof DsHttpError ? e.status : typeof e.status === "number" ? e.status : 500
      if (status >= 500) console.error("[ds-local]", e)
      if (!res.headersSent) send(res, status, { error: e.message })
    }),
  )
  await new Promise<void>((done, fail) => { srv.once("error", fail); srv.listen(opts.port ?? 0, opts.host ?? "127.0.0.1", () => done()) })
  const port = (srv.address() as { port: number }).port
  return { port, close: () => new Promise<void>((done) => srv.close(() => done())) }
}

// ---------------------------------------------------------------- 命令行（打包成 engine/ds-local.mjs 后运行）
export async function cli(argv: string[], here: string) {
  const [cmd, ...rest] = argv
  const arg = (name: string) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : undefined }
  const dir = resolve(arg("dir") ?? join(here, ".."))
  const kit = await loadKit(here)
  const engine = new LocalEngine(dir, kit)
  if (cmd === "check") {
    const r = await engine.check()
    console.log(JSON.stringify({ ...r, warnings: (r.warnings as unknown[]).slice(0, 20), warningCount: (r.warnings as unknown[]).length }, null, 2))
    process.exitCode = r.ok ? 0 : 2
    return
  }
  if (cmd === "serve") {
    const server = arg("server")
    if (!server || !/^https?:\/\//.test(server)) throw new Error("serve 需要 --server <后台地址>")
    const s = await serve(engine, { server, port: Number(arg("port") ?? 0) })
    console.log(JSON.stringify({ port: s.port }))
    return
  }
  throw new Error("用法：ds-local.mjs serve --server <后台地址> [--port 0] | check")
}

// 打包入口：直接运行时执行命令行
const self = (() => { try { return fileURLToPath(import.meta.url) } catch { return "" } })()
if (self && process.argv[1] && resolve(process.argv[1]) === self) {
  cli(process.argv.slice(2), dirname(self)).catch((e: Error) => { console.error(e.message); process.exit(1) })
}
