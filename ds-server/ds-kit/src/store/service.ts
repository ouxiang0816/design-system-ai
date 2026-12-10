// Local HTTP service (spec §13.1). node:http so it runs inside Octo's Electron main process as well as under Bun.
// Listens on 127.0.0.1 only; every request needs the x-ds-token generated at start; JSON responses are never cached.
import { randomBytes } from "node:crypto"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import { readFileSync } from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import path from "node:path"
import { DsError } from "./fsx.ts"
import { Store, type Role, type SourceKind, type StoreOptions } from "./store.ts"

export type ServiceOptions = { store: string; role: Role; port?: number; token?: string; by?: string; render?: StoreOptions["render"] }
export type Service = { port: number; token: string; url: string; store: Store; stop: () => Promise<void> }

const KINDS: SourceKind[] = ["system", "tokens", "styles", "component", "pattern", "guide", "index"]
const TYPES: Record<string, string> = { ".json": "application/json; charset=utf-8", ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".md": "text/markdown; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png" }

const errorBody = (code: string, message: string, detail?: unknown) => ({ ok: false, errors: [{ code, level: "error", file: "", path: "", message }], warnings: [], ...(detail !== undefined ? { detail } : {}) })

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  if (!chunks.length) return {}
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) } catch { throw new DsError("SCHEMA_INVALID", "请求体不是合法 JSON") }
}

async function raw(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let n = 0
  for await (const c of req) { n += (c as Buffer).length; if (n > limit) throw new DsError("SCHEMA_INVALID", `上传内容超过 ${Math.round(limit / 1024 / 1024)} MB`, 413); chunks.push(c as Buffer) }
  return Buffer.concat(chunks)
}

const sendJson = (res: ServerResponse, status: number, data: unknown) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" })
  res.end(JSON.stringify(data))
}
const sendFile = (res: ServerResponse, p: string) => {
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] ?? (/\.jpe?g$/.test(p) ? "image/jpeg" : /\.webp$/.test(p) ? "image/webp" : "application/octet-stream"), "cache-control": "no-store" })
  res.end(readFileSync(p))
}

/**
 * 工具包 HTTP 接口的路由（不含鉴权）。startService 在本机令牌校验通过后调用它；
 * 多人部署的后台服务先按工号鉴权、为这个请求建好 Store（by = 工号），再调用它。
 * pathname 以 /api/ 开头；挂在别的前缀下时，调用方传入去掉前缀后的路径。
 */
export async function handleServiceRequest(store: Store, req: IncomingMessage, res: ServerResponse, pathname?: string): Promise<void> {
  const send = sendJson, file = sendFile
  try {
    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    const seg = (pathname ?? url.pathname).split("/").filter(Boolean).map(decodeURIComponent)
    const m = req.method ?? "GET"
    if (seg[0] !== "api") throw new DsError("NOT_FOUND", "没有这个接口", 404)

    // GET /api/systems
    if (m === "GET" && seg.length === 2 && seg[1] === "systems") return send(res, 200, { ok: true, systems: store.listSystems() })
    // GET /api/resolve?session=&system=
    if (m === "GET" && seg[1] === "resolve") {
      const session = url.searchParams.get("session"), system = url.searchParams.get("system")
      if (!session || !system) throw new DsError("SCHEMA_INVALID", "需要 session 和 system")
      return send(res, 200, { ok: true, ...(await store.resolve(session, system)) })
    }
    // POST /api/bindings/upgrade
    if (m === "POST" && seg[1] === "bindings" && seg[2] === "upgrade") {
      const b = await body(req)
      return send(res, 200, { ok: true, ...(await store.upgrade(String(b.session), String(b.system))) })
    }
    // POST /api/import — JSON { path, confirm } for a package on this machine, or the zip itself as the body; ?confirm=1 to overwrite
    if (m === "POST" && seg[1] === "import") {
      const confirm = url.searchParams.get("confirm") === "1"
      const type = String(req.headers["content-type"] ?? "")
      if (type.includes("application/json")) {
        const b = await body(req)
        if (typeof b.path !== "string") throw new DsError("SCHEMA_INVALID", "需要 path（导入包文件夹或 zip 的路径）")
        return send(res, 200, await store.importPackage(b.path, { confirm: confirm || !!b.confirm }))
      }
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(c as Buffer)
      const tmp = mkdtempSync(path.join(os.tmpdir(), "dskit-upload-"))
      try {
        const zip = path.join(tmp, "package.zip")
        writeFileSync(zip, Buffer.concat(chunks))
        return send(res, 200, await store.importPackage(zip, { confirm }))
      } finally {
        rmSync(tmp, { recursive: true, force: true })
      }
    }

    // W13 POST /api/inspect — check a package without importing (zip body, or JSON { path }); read-only preview files
    if (m === "POST" && seg[1] === "inspect" && seg.length === 2) {
      const type = String(req.headers["content-type"] ?? "")
      if (type.includes("application/json")) {
        const b = await body(req)
        if (typeof b.path !== "string") throw new DsError("SCHEMA_INVALID", "需要 path（导入包文件夹或 zip 的路径）")
        return send(res, 200, await store.inspectPackage(b.path))
      }
      const tmp = mkdtempSync(path.join(os.tmpdir(), "dskit-upload-"))
      try {
        const zip = path.join(tmp, "package.zip")
        writeFileSync(zip, await raw(req, 200 * 1024 * 1024))
        return send(res, 200, await store.inspectPackage(zip))
      } finally {
        rmSync(tmp, { recursive: true, force: true })
      }
    }
    if (m === "GET" && seg[1] === "inspect" && seg[3] === "site") return file(res, store.inspectFile(seg[2], seg.slice(4).join("/")))

    if (seg[1] !== "systems" || !seg[2]) throw new DsError("NOT_FOUND", "没有这个接口", 404)
    const id = seg[2]
    if (m === "GET" && seg.length === 3) return send(res, 200, { ok: true, system: store.getSystem(id) })
    if (m === "GET" && seg[3] === "imports") return send(res, 200, { ok: true, imports: store.imports(id) })
    // W13 listing: name, author, description, enabled, admins, default; cover image
    // DELETE /api/systems/:id — 删除设计系统（目录移到 ds-trash）
    if (m === "DELETE" && seg.length === 3) return send(res, 200, await store.deleteSystem(id))
    if (m === "PATCH" && seg[3] === "listing") return send(res, 200, await store.updateListing(id, (await body(req)) as never))
    if (m === "PUT" && seg[3] === "cover") return send(res, 200, await store.setCover(id, await raw(req, 2 * 1024 * 1024 + 1), String(req.headers["content-type"] ?? "")))
    if (m === "GET" && seg[3] === "cover") return file(res, store.coverFile(id))

    if (seg[3] === "source") {
      const kind = seg[4] as SourceKind
      if (!KINDS.includes(kind)) throw new DsError("SCHEMA_INVALID", `kind 只能是 ${KINDS.join(" / ")}`)
      const key = seg.slice(5).join("/") || undefined
      if (m === "GET") return send(res, 200, { ok: true, ...store.getSource(id, kind, key) })
      if (m === "PUT") {
        const b = await body(req)
        if (typeof b.expectedRevision !== "number") throw new DsError("REVISION_CONFLICT", "写来源必须带 expectedRevision", 409)
        const r = await store.putSource(id, kind, key, b.content, b.expectedRevision, b.summary as string | undefined)
        return send(res, r.written ? 200 : 422, r)
      }
    }
    if (m === "POST" && seg[3] === "validate") {
      const b = await body(req)
      const r = b.content !== undefined ? store.validate(id, { kind: b.kind as SourceKind, key: b.key as string | undefined, content: b.content }) : store.validate(id)
      return send(res, 200, r)
    }
    if (m === "POST" && seg[3] === "preview") {
      const b = await body(req)
      return send(res, 200, await store.preview(id, b.only as string[] | undefined))
    }
    if (m === "POST" && seg[3] === "publish") {
      const b = await body(req)
      return send(res, 200, await store.publish(id, { note: String(b.note ?? ""), version: b.version as string | undefined, allowUnchanged: !!b.allowUnchanged }))
    }
    if (m === "POST" && seg[3] === "rollback") {
      const b = await body(req)
      return send(res, 200, await store.rollback(id, String(b.releaseId)))
    }
    // GET /api/systems/:id/releases/:rid/site/*
    if (m === "GET" && seg[3] === "releases" && seg[5] === "site") {
      const f = store.siteFile(id, seg[4], seg.slice(6).join("/"))
      res.writeHead(200, { "content-type": TYPES[path.extname(f.path)] ?? "application/octet-stream", "cache-control": f.immutable && seg[4] !== "current" ? "public, max-age=31536000, immutable" : "no-store" })
      res.end(readFileSync(f.path))
      return
    }
    throw new DsError("NOT_FOUND", "没有这个接口", 404)
  } catch (e) {
    if (e instanceof DsError) return send(res, e.status, errorBody(e.code, e.message, e.detail))
    console.error("[ds-service]", e)
    return send(res, 500, errorBody("INTERNAL", (e as Error).message))
  }
}

export function startService(opts: ServiceOptions): Promise<Service> {
  const store = new Store(opts.store, opts.role, opts.by, { render: opts.render })
  const token = opts.token ?? randomBytes(16).toString("hex")
  const server = createServer(async (req, res) => {
    if (req.headers["x-ds-token"] !== token) return sendJson(res, 401, errorBody("UNAUTHORIZED", "缺少或错误的 x-ds-token"))
    return handleServiceRequest(store, req, res)
  })

  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(opts.port ?? 0, "127.0.0.1", () => {
      const port = (server.address() as { port: number }).port
      resolve({ port, token, url: `http://127.0.0.1:${port}`, store, stop: () => new Promise((r) => server.close(() => r())) })
    })
  })
}
