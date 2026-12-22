// 设计系统后台服务（内网部署）。
//
// 一个 Node 进程，负责设计系统仓库的全部写操作和多人共享：
//   · 设计系统页（网站 + 管理模式）的接口：草稿、编辑、待确认审核、发布、回滚——Octo 桌面端带用户凭证转发过来
//   · 管理 Agent 的管理工具接口 /api/ws/<id>/admin/*（读草稿、校验、提交提案）
//   · 仓库镜像：各端拉取已发布版本（Agent 包 + 网站数据）到本地，生成时读本地
//   · 管理台接口 /admin-api/*（导入、上架、停用、封面、指定管理员），只给平台管理员
// 12-09 起管理台和设计系统页由这一个后端统一管控（原来单独的 ds-admin-server 已合并回来，接口路径不变）。
//
// 接口前缀：所有接口都挂在 basePath（默认 /design-system-server）下，如 /design-system-server/api/list、/design-system-server/ws/<id>/…，
// 内网域名下挂了很多服务，避免和别的服务重名；不带前缀的请求 404。服务返回的地址（网站、封面、Skill 包、回调）都带上前缀。
// 身份（统一登录门户方案）：服务不做鉴权。前端每个请求的查询串带 account（工号）、name（姓名），后端只消费、不校验（见 users.ts）。
// 权限：配置 auth: true 时按 account 判断（registry 里的 admins + 平台管理员名单），缺 account 或不匹配 → 403，没有 401。
// 这一期默认不开（auth 缺省为 false）：所有人都按平台管理员处理，没带 account 的记为 anonymous；判断逻辑保留，打开开关即恢复。
// 公开读类接口（列表、镜像、发布产物、设计系统网站 /ws/、封面、预览图）不要求用户字段，匿名也能用。
// 存储：<dataDir>/ds-store（和单机版同一个格式），<dataDir>/ds-kit（工具包与网站外壳缓存），<dataDir>/pixso-previews。
import * as http from "node:http"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { basename, extname, join, resolve, sep } from "node:path"
import { DesignSystemStore, DsHttpError, installKit, loadKit, type Kit, type Logger, type RenderIssue, type RenderSource } from "./design-system-store"
import { fileUsers, userFromQuery, type User } from "./users"
import { fileViewStats, mysqlViewStats } from "./stats"
import { attachMysql, type MysqlConfig, type MysqlStore } from "./mysql-store"
import { LocalDrafts, decodeFiles, encodeFiles, filesHash } from "./local-draft"
import { createPixso, measureWith, PixsoError } from "./pixso"
import { filePeople, MAX_NAME, validEmployeeId } from "./people"
import { describeListing, fileOpLog, OP_TYPES, type OpInput } from "./oplog"

export type ServerConfig = {
  host: string
  port: number
  /** 数据目录：ds-store/、ds-kit/、pixso-previews/ 都在这里 */
  dataDir: string
  /** 工具包资源（resources/design-system-kit：v2/ 工具包、s7_site.py、site/ 网站外壳） */
  resourcesKit: string
  /** 平台管理员工号：可以管理所有设计系统，也只有他们能用管理台（/admin-api/）。auth 为 true 时才生效 */
  platformAdmins: string[]
  /** 权限校验开关：true 时按 account 判断管理员、缺身份 403；默认 false（这一期不校验，所有人都能管理） */
  auth?: boolean
  /** 接口前缀，默认 /design-system-server；传空字符串表示不加前缀（仅测试用） */
  basePath?: string
  /** 允许的 Pixso 链接域名（正则），默认公网 pixso.cn / pixso.net 和 Octo 的 Pixso（octo-cd2 / octo-v2beta.hdesign.huawei.com）；内网私有部署时改成内网域名 */
  pixsoHosts?: string
  /** 关联的 Pixso 链接允许 http（DS_PIXSO_ALLOW_HTTP=1）：只给本地联调用（如 http://localhost:3667），正式环境保持关闭 */
  pixsoAllowHttp?: boolean
  /** MySQL：可编辑数据（登记表、草稿、来源）以数据库为准，发布产物留在 dataDir。不配置时只用本地文件（仅联调用） */
  mysql?: MysqlConfig
  /**
   * 本服务对外的地址（如 https://ds.intra），写进管理 Skill 包的 config.json，Skill 脚本据此连后台。
   * 不配置时按请求头（X-Forwarded-Proto / X-Forwarded-Host / Host）推算。
   */
  publicUrl?: string
  /** 设计系统管理 Skill 的源目录（SKILL.md、scripts/），默认 resources/admin-skill */
  adminSkillDir?: string
  /**
   * 组件库列表脚本 fetch-subscribe.js（导出 fetchSubscribedLibraries；设计系统网站运行时按 <后台地址>/fetch-subscribe.js 加载）。
   * 内网替换成自己的脚本时配这个路径（DS_FETCH_SUBSCRIBE）；默认 resources/design-system-kit/site/fetch-subscribe.js（本地演示数据）
   */
  fetchSubscribeFile?: string
  /**
   * 门户代发请求的放行地址前缀（DS_RELAY_ALLOW_PATHS，逗号分隔，如 "/main/rest.root/xxx/subscribe/"）。
   * fetch-subscribe.js 用 ctx.fetch 发的请求由门户（和网关同域）代发、自动带登录信息，只放行：内置的组件明细、缩略图（只读）+ 这里配的前缀（可 GET / POST）。
   * 只能是本域的路径（/ 开头），不能是别的域名。
   */
  relayAllowPaths?: string | string[]
  /** Pixso 地址（内网私有部署时改，DS_PIXSO_URL），默认 https://pixso.cn */
  pixsoUrl?: string
  /** 测试用：替换访问 Pixso 的网络请求（同时允许 http 的 Pixso 地址） */
  pixsoFetch?: (url: string | URL, init?: RequestInit) => Promise<Response>
  /** 发布前的浏览器渲染检查（测试时换成空实现）；不配置时用工具包自带的 */
  render?: (source: RenderSource) => Promise<RenderIssue[]>
  log?: Logger
}

type FullKit = Kit & {
  openBrowser: () => Promise<{ newPage: (o?: object) => Promise<any>; close: () => Promise<void> } | undefined>
  zipFiles: (files: Record<string, Uint8Array | string>) => Buffer
  readTree: (dir: string) => Map<string, Uint8Array>
  handleServiceRequest: (store: unknown, req: http.IncomingMessage, res: http.ServerResponse, pathname?: string) => Promise<void>
  canManageUser: (root: string, employeeId: string | undefined, systemId: string | undefined, admins: readonly string[]) => boolean
  isPlatformAdminUser: (employeeId: string | undefined, admins: readonly string[]) => boolean
}
type KitStoreFull = {
  registry: () => { default?: string | null; systems: Record<string, { name: string; status: string; skillName: string; current?: string | null; author?: string; description?: string; cover?: string; updatedAt?: string }> }
  skillZip: (id: string, rid: string) => { releaseId: string; path: string; skillName: string }
  releaseSourceDir: (id: string, rid: string) => { releaseId: string; dir: string }
  pointer: (id: string) => { current: string } | undefined
  release: (id: string, rid: string) => { version: string; note: string; publishedAt?: string }
  getSource: (id: string, kind: string, key?: string) => { content: any; revision: number; file?: string }
  validate: (id: string, c?: { kind: string; key?: string; content: unknown }) => { ok: boolean; errors: unknown[]; warnings: unknown[] }
  propose: (id: string, p: { kind: string; key: string; content: unknown; summary: string }) => Promise<unknown>
}

class HttpError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".md": "text/markdown; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ttf": "font/ttf", ".ico": "image/x-icon",
}
const validId = (id: string) => /^[a-z][a-z0-9-]{0,63}$/.test(id)

async function readBody(req: http.IncomingMessage, limit = 4 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > limit) throw new HttpError("请求内容过大", 413)
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}
async function body(req: http.IncomingMessage): Promise<any> {
  const raw = (await readBody(req)).toString("utf8")
  try { return JSON.parse(raw || "{}") } catch { throw new HttpError("请求内容不是有效 JSON") }
}
function send(res: http.ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" })
  res.end(JSON.stringify(value))
}
/** 同时收下写给浏览器的响应内容（工具包的接口直接写 res），写操作记录时要用里面的结果 */
function captureJson(res: http.ServerResponse) {
  const chunks: Buffer[] = []
  const keep = (c: unknown) => { if (c && typeof c !== "function") chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c))) }
  const write = res.write.bind(res), end = res.end.bind(res)
  res.write = ((c: unknown, ...rest: unknown[]) => { keep(c); return (write as (...a: unknown[]) => boolean)(c, ...rest) }) as typeof res.write
  res.end = ((c?: unknown, ...rest: unknown[]) => { keep(c); return (end as (...a: unknown[]) => http.ServerResponse)(c, ...rest) }) as typeof res.end
  return () => {
    try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) } catch { return undefined }
  }
}
async function serveFile(res: http.ServerResponse, root: string, relative: string, cache = "no-store") {
  const base = resolve(root)
  const file = resolve(base, relative)
  if (file !== base && !file.startsWith(base + sep)) throw new HttpError("无效路径", 400)
  const data = await readFile(file).catch(() => { throw new HttpError("文件不存在", 404) })
  res.writeHead(200, { "content-type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream", "cache-control": cache, "x-content-type-options": "nosniff" })
  res.end(data)
}

export function parsePixsoLink(value: unknown, hosts: RegExp, allowHttp = false) {
  let url: URL
  try { url = new URL(String(value ?? "").trim()) } catch { throw new HttpError("请输入完整的 HTTPS Pixso 链接") }
  const okProtocol = url.protocol === "https:" || (allowHttp && url.protocol === "http:")
  if (!okProtocol || url.username || url.password || !hosts.test(url.hostname)) throw new HttpError(allowHttp ? "不是允许的 Pixso 链接" : "仅接受 HTTPS Pixso 链接")
  const fileKey = url.pathname.match(/\/(?:app\/)?(?:design|editor)\/([A-Za-z0-9_-]+)(?:\/|$)/)?.[1]
  const nodeId = decodeURIComponent(url.searchParams.get("item-id") || url.searchParams.get("node-id") || "")
  if (!fileKey) throw new HttpError("链接里没有 Pixso 文件信息")
  return { url: url.toString(), fileKey, nodeId }
}
function cleanMappings(input: unknown, hosts: RegExp, allowHttp = false) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new HttpError("关联数据格式无效")
  return Object.fromEntries(
    Object.entries(input as Record<string, Record<string, unknown>>).map(([key, value]) => {
      if (!/^[^/.][^]*$/.test(key) || key.includes("..") || !value || typeof value !== "object") throw new HttpError("关联数据格式无效")
      const link = parsePixsoLink(value.url, hosts, allowHttp)
      if (link.fileKey !== value.fileKey || link.nodeId !== value.nodeId) throw new HttpError(`「${key}」的关联与链接不一致`)
      const { url, fileKey, nodeId, componentKey, designName, library, nodeType, width, height, variantCount, variants, previewUrl, readAt } = value as Record<string, any>
      return [key, { url, fileKey, nodeId, componentKey, designName: String(designName || nodeId), library, nodeType, width, height, variantCount, variants, previewUrl, readAt }]
    }),
  )
}

/** 发布版本里同步给客户端的文件：agent/、site/、release.json。版本不可变，清单按版本缓存。 */
function releaseManifest(storeRoot: string, id: string, rid: string, cache: Map<string, Array<{ path: string; size: number; sha256: string }>>) {
  const key = `${id}/${rid}`
  const hit = cache.get(key)
  if (hit) return hit
  const root = join(storeRoot, id, "releases", rid)
  if (!existsSync(join(root, "release.json"))) throw new HttpError("没有这个发布版本", 404)
  const out: Array<{ path: string; size: number; sha256: string }> = []
  const walk = (rel: string) => {
    const abs = join(root, rel)
    for (const name of readdirSync(abs)) {
      const r = rel ? `${rel}/${name}` : name
      const st = statSync(join(root, r))
      if (st.isDirectory()) walk(r)
      else out.push({ path: r, size: st.size, sha256: createHash("sha256").update(readFileSync(join(root, r))).digest("hex") })
    }
  }
  out.push({ path: "release.json", size: statSync(join(root, "release.json")).size, sha256: createHash("sha256").update(readFileSync(join(root, "release.json"))).digest("hex") })
  for (const d of ["agent", "site"]) if (existsSync(join(root, d))) walk(d)
  cache.set(key, out)
  return out
}

/** 权限开关没开时，没带 account 的请求用的工号 */
export const ANONYMOUS = "anonymous"
export const DEFAULT_BASE_PATH = "/design-system-server"

export async function startServer(cfg: ServerConfig) {
  const BASE = (cfg.basePath ?? DEFAULT_BASE_PATH).replace(/\/+$/, "")
  if (BASE && !/^\/[\w-]+(\/[\w-]+)*$/.test(BASE)) throw new Error(`接口前缀格式不对：${BASE}（例如 /design-system-server）`)
  const log: Logger = cfg.log ?? console
  mkdirSync(cfg.dataDir, { recursive: true })
  const storeRoot = join(cfg.dataDir, "ds-store")
  mkdirSync(storeRoot, { recursive: true })
  const previews = join(cfg.dataDir, "pixso-previews")
  mkdirSync(previews, { recursive: true })
  const hosts = new RegExp(cfg.pixsoHosts ?? "^(?:(?:[a-z0-9-]+\\.)*pixso\\.(cn|net)|octo-(?:cd2|v2beta)\\.hdesign\\.huawei\\.com)$")
  const home = await installKit(cfg.dataDir, cfg.resourcesKit, log)
  const kit = (await loadKit(home)) as FullKit
  for (const f of ["canManageUser", "handleServiceRequest", "isPlatformAdminUser", "zipFiles", "readTree", "openBrowser"] as const)
    if (typeof kit[f] !== "function") throw new Error(`工具包版本过旧：缺少 ${f}，请用迁移包里的 ds-kit`)
  const RawStore = kit.Store as unknown as new (root: string, role: "octo" | "admin", by?: string, opts?: { render?: ServerConfig["render"] }) => KitStoreFull
  let db: MysqlStore | undefined
  if (cfg.mysql) db = await attachMysql(storeRoot, cfg.mysql, kit as never, log)
  else log.warn("[ds-server] 注意：没有配置 MySQL，数据只存在本地文件（仅联调用）")
  const manifests = new Map<string, Array<{ path: string; size: number; sha256: string }>>()
  const views = db ? mysqlViewStats(db) : fileViewStats(cfg.dataDir)
  const people = db ? db.people : filePeople(cfg.dataDir)
  const oplog = db ? db.oplog : fileOpLog(cfg.dataDir)
  const users = db ? db.users : fileUsers(cfg.dataDir)
  /** 记一条操作记录；记录失败只打日志，不影响已经成功的操作 */
  const record = async (actor: string, e: Omit<OpInput, "actor">) => {
    try { await oplog.add({ actor, ...e }) } catch (err) { log.warn("[ds-server] 写操作记录失败：", (err as Error).message) }
  }
  const roster = async () => new Map((await people.list().catch(() => [])).map((p) => [p.employeeId, p.name]))
  const sysName = (user: User, id: string) => (new RawStore(storeRoot, "octo", user.employeeId).registry().systems[id]?.name ?? id)
  /** 当前版本号（发布、回滚后记录用） */
  const currentVersion = (user: User, id: string) => {
    const st = new RawStore(storeRoot, "octo", user.employeeId)
    const cur = st.pointer(id)?.current
    return cur ? st.release(id, cur).version : ""
  }

  // 工号 → 名字：先看管理台「人员管理」登记的姓名（ds_person），再看请求带来的名字缓存（ds_user），都没有就显示工号。
  // 头像不在服务端存：前端按工号拼 w3 头像地址。avatar 字段保留为空，兼容旧网站脚本。
  async function authorsOf(admins: readonly string[] | undefined) {
    const ids = [...new Set((admins ?? []).filter(Boolean))]
    if (!ids.length) return []
    const named = await roster()
    const cached = ids.some((id) => !named.get(id)) ? await users.names(ids).catch(() => new Map<string, string>()) : new Map<string, string>()
    return ids.map((id) => ({ employeeId: id, name: named.get(id) || cached.get(id) || id, avatar: "" }))
  }
  const registryEntry = (user: User, id: string) => new RawStore(storeRoot, "octo", user.employeeId).registry().systems[id] as { admins?: string[] } | undefined

  // 权限开关：没开时（这一期默认）谁都能管理、都算平台管理员；判断逻辑保留，开了就按工号判断
  const authOn = cfg.auth === true
  const canManageId = (employeeId: string, id?: string) => !authOn || kit.canManageUser(storeRoot, employeeId, id, cfg.platformAdmins)
  const canManage = (user: User, id?: string) => canManageId(user.employeeId, id)
  /** 名单里的「是否平台管理员」标记（展示用，按配置算，不受开关影响） */
  const listedPlatformAdmin = (employeeId: string) => kit.isPlatformAdminUser(employeeId, cfg.platformAdmins)
  const isPlatformAdmin = (user: User) => !authOn || listedPlatformAdmin(user.employeeId)
  /** 每个请求一个实例：操作记录写工号，权限按工号判断，不往本机 skill 目录装包 */
  const service = (user: User) =>
    new DesignSystemStore(kit, cfg.dataDir, cfg.resourcesKit, log, cfg.render, { by: user.employeeId, canManage: (id) => canManage(user, id), installSkills: false })
  // 本机草稿（src/local-draft.ts）：网站在 Octo 里打开、请求头带 x-ds-draft: local 时，编辑接口作用在这个人的临时工作区上
  const local = new LocalDrafts(kit, cfg.dataDir, cfg.resourcesKit, log, cfg.render)
  // 12-21：本机草稿整包替换、管理台导入检查时工具包也会做渲染检查，要用和发布同一个渲染设置（配置关了渲染检查时这里也不开浏览器）
  const storeOpts = cfg.render ? { render: cfg.render } : undefined
  const mainStore = (user: User) => new RawStore(storeRoot, "octo", user.employeeId, storeOpts) as unknown as Parameters<LocalDrafts["base"]>[0]
  const isLocal = (req: http.IncomingMessage) => req.headers["x-ds-draft"] === "local"
  /** 网站编辑接口用的实例：本机草稿模式 → 工作区；否则正式仓库，但只读（浏览器直接打开时不能改，草稿只在 Octo 本机） */
  const siteService = (user: User, req: http.IncomingMessage, id: string) => {
    if (!isLocal(req)) return new DesignSystemStore(kit, cfg.dataDir, cfg.resourcesKit, log, cfg.render, { by: user.employeeId, canManage: () => false, installSkills: false })
    needManage(user, id)
    if (!local.has(user.employeeId, id)) throw new HttpError("服务端没有你的这份草稿，请重新打开设计系统页", 409)
    return local.service(user.employeeId, (x) => canManage(user, x))
  }
  /** 本机草稿发布：工作区来源整包替换正式草稿，再按正式流程发布（最后发布的为准，不比修订号）；成功后丢掉工作区 */
  async function publishLocal(user: User, id: string, note: string) {
    needManage(user, id)
    const main = mainStore(user)
    const r = await local.replaceMain(main, user.employeeId, id, note)
    const ds = service(user)
    const out = await ds.publish(id, { note, expectedRevision: main.draft(id).revision })
    // 发布后本机草稿作废：工作区换成刚发布的版本（网站刷新后看到的就是发布版本；外层页面收到 dsm:published 后把本机草稿也换掉）
    try {
      const b = local.base(main, id)
      local.load(main, user.employeeId, id, b.files, b.baseRelease)
    } catch (e) {
      log.warn("[ds-server] 发布后重置工作区失败，丢弃", (e as Error).message)
      local.discard(user.employeeId, id)
    }
    const files = r.changed as string[]
    await record(user.employeeId, {
      type: "发布", systemId: id, systemName: sysName(user, id), summary: `发布 V${currentVersion(user, id)}${note ? `：${note}` : ""}`,
      details: [`版本：V${currentVersion(user, id)}`, ...(note ? [`说明：${note}`] : []), `改动 ${files.includes("*") ? "全部" : files.length} 个文件`, ...files.filter((f) => f !== "*").slice(0, 30).map((f) => `· ${f}`), ...(files.length > 30 ? [`…另有 ${files.length - 30} 个`] : [])],
    })
    return { ...out, changedFiles: r.changed }
  }
  // ---------------------------------------------------------------- 人员管理（管理台 /admin-api/people，只给平台管理员）
  //   GET    /admin-api/people        名单（带每个人管理的设计系统、是否平台管理员）
  //   POST   /admin-api/people        新增 { employeeId, name }，工号重复 409
  //   PATCH  /admin-api/people/<工号>  改姓名 { name }（工号不能改，要改就删了重加）
  //   DELETE /admin-api/people/<工号>  删除；还是某个设计系统的管理员时 409，先在上架信息里移除
  const adminsBySystem = (user: User) => {
    const reg = new RawStore(storeRoot, "octo", user.employeeId).registry().systems as Record<string, { name: string; admins?: string[] }>
    return Object.entries(reg).map(([id, s]) => ({ id, name: s.name, admins: s.admins ?? [] }))
  }
  const cleanName = (v: unknown) => {
    const name = String(v ?? "").trim()
    if (!name) throw new HttpError("姓名不能为空")
    if (name.length > MAX_NAME) throw new HttpError(`姓名不能超过 ${MAX_NAME} 个字`)
    return name
  }
  async function sendPeople(req: http.IncomingMessage, res: http.ServerResponse, user: User, method: string, id: string | undefined) {
    if (id === undefined && method === "GET") {
      const systems = adminsBySystem(user)
      const rows = (await people.list()).map((p) => ({
        ...p,
        platformAdmin: listedPlatformAdmin(p.employeeId),
        systems: systems.filter((s) => s.admins.includes(p.employeeId)).map(({ id, name }) => ({ id, name })),
      }))
      return send(res, 200, { ok: true, people: rows })
    }
    if (id === undefined && method === "POST") {
      const b = await body(req)
      const employeeId = String(b.employeeId ?? "").trim()
      if (!validEmployeeId(employeeId)) throw new HttpError("工号只能是字母、数字、下划线或短横线（最多 64 位）")
      const name = cleanName(b.name)
      if (!(await people.add({ employeeId, name }, user.employeeId))) throw new HttpError(`工号 ${employeeId} 已经在名单里`, 409)
      await record(user.employeeId, { type: "新增人员", systemId: null, systemName: null, summary: `新增 ${name}（${employeeId}）`, details: [`姓名：${name}`, `工号：${employeeId}`] })
      return send(res, 201, { ok: true, person: await people.get(employeeId) })
    }
    if (id !== undefined && method === "PATCH") {
      const name = cleanName((await body(req)).name)
      const old = await people.get(id)
      if (!old || !(await people.rename(id, name))) throw new HttpError("名单里没有这个工号", 404)
      if (old.name !== name) await record(user.employeeId, { type: "修改人员", systemId: null, systemName: null, summary: `修改 ${id} 的姓名`, details: [`姓名：「${old.name}」 → 「${name}」`] })
      return send(res, 200, { ok: true, person: await people.get(id) })
    }
    if (id !== undefined && method === "DELETE") {
      const used = adminsBySystem(user).filter((s) => s.admins.includes(id))
      if (used.length) throw new HttpError(`还是「${used.map((s) => s.name).join("」「")}」的管理员，先在上架信息里移除再删除`, 409)
      const old = await people.get(id)
      if (!old || !(await people.remove(id))) throw new HttpError("名单里没有这个工号", 404)
      await record(user.employeeId, { type: "删除人员", systemId: null, systemName: null, summary: `删除 ${old.name}（${id}）`, details: [`姓名：${old.name}`, `工号：${id}`] })
      return send(res, 200, { ok: true })
    }
    throw new HttpError("不支持的请求", 405)
  }
  // ---------------------------------------------------------------- 管理台写操作 → 操作记录
  type Registry = { default?: string | null; systems: Record<string, { name: string; status: string; author?: string; description?: string; admins?: string[] }> }
  async function recordAdmin(user: User, method: string, path: string, before: Registry, result: any) {
    const after = new RawStore(storeRoot, "octo", user.employeeId).registry() as Registry
    const add = (e: Omit<OpInput, "actor">) => record(user.employeeId, e)
    if (method === "POST" && path === "/admin-api/import") {
      const id = String(result?.systemId ?? "")
      if (!id) return
      const isNew = !before.systems[id]
      const imp = (new RawStore(storeRoot, "octo", user.employeeId) as unknown as { imports?: (id: string) => Array<{ manifest?: { sourceSpec?: { name?: string; version?: string }; converter?: { name?: string; version?: string } } }> }).imports?.(id)?.at(-1)
      const spec = imp?.manifest?.sourceSpec
      const overwrote = (result?.overwrote ?? []) as string[]
      return add({
        type: "导入", systemId: id, systemName: after.systems[id]?.name ?? id,
        summary: isNew ? "导入新的设计系统" : "再次导入，更新草稿",
        details: [
          ...(spec?.name ? [`导入包：${spec.name}${spec.version ? ` ${spec.version}` : ""}`] : []),
          ...(imp?.manifest?.converter?.name ? [`转化工具：${imp.manifest.converter.name} ${imp.manifest.converter.version ?? ""}`.trim()] : []),
          `草稿修订号：${result?.revision ?? "—"}`,
          `检查结果：${(result?.needsFix ?? []).length} 个待修复、${(result?.warnings ?? []).length} 个提醒`,
          ...(overwrote.length ? [`覆盖了上次导入后改过的 ${overwrote.length} 个文件`] : []),
        ],
      })
    }
    const del = path.match(/^\/admin-api\/systems\/([^/]+)$/)
    if (method === "DELETE" && del) {
      const id = decodeURIComponent(del[1])
      for (const k of manifests.keys()) if (k.startsWith(`${id}/`)) manifests.delete(k)
      const b = before.systems[id] as { name: string; status: string; admins?: string[]; current?: string | null } | undefined
      const names = await roster()
      const who = (x: string) => (names.get(x) ? `${names.get(x)}（${x}）` : x)
      return add({
        type: "删除设计系统", systemId: id, systemName: b?.name ?? id, summary: `删除「${b?.name ?? id}」`,
        details: [
          `标识：${id}`,
          `删除前状态：${b?.status === "disabled" ? "已停用" : b?.current ? "已发布" : "未发布"}${before.default === id ? "（默认）" : ""}`,
          ...(b?.admins?.length ? [`管理员：${b.admins.map(who).join("、")}`] : []),
          ...(result?.trash ? ["文件已移到服务器数据目录的 ds-trash/，需要时可以找回"] : []),
        ],
      })
    }
    const m = path.match(/^\/admin-api\/systems\/([^/]+)\/(listing|cover|publish|rollback|source)(?:\/(.*))?$/)
    if (!m) return
    const id = decodeURIComponent(m[1])
    const name = after.systems[id]?.name ?? before.systems[id]?.name ?? id
    if (m[2] === "listing") {
      const d = describeListing(before.systems[id], after.systems[id], before.default === id, after.default === id, await roster())
      if (!d.details.length) return
      return add({ type: d.type, systemId: id, systemName: name, summary: d.type === "修改上架信息" && d.details.length > 1 ? `修改：${[...new Set(d.details.map((x) => x.split("：")[0]))].join("、")}` : d.details[0], details: d.details })
    }
    if (m[2] === "cover") return add({ type: "更换封面", systemId: id, systemName: name, summary: "更换封面", details: ["上传了新的封面图"] })
    if (m[2] === "publish" || m[2] === "rollback") {
      const v = currentVersion(user, id)
      return add({ type: m[2] === "publish" ? "发布" : "回滚", systemId: id, systemName: name, summary: `${m[2] === "publish" ? "发布" : "回滚到"} V${v}`, details: [`当前版本：V${v}`] })
    }
    if (m[2] === "source" && method === "PUT") return add({ type: "修改来源", systemId: id, systemName: name, summary: `修改 ${m[3] ?? "来源"}`, details: [`来源：${decodeURIComponent(m[3] ?? "")}`, ...(result?.revision ? [`草稿修订号：${result.revision}`] : [])] })
  }
  const needManage = (user: User, id: string) => {
    if (!authOn) return
    if (!user.employeeId) throw new HttpError("没有登录身份（请求没带 account），不能编辑、确认和发布", 403)
    if (!canManage(user, id)) throw new HttpError("只有设计系统管理员能编辑、确认和发布", 403)
  }
  const needUser = (user: User) => {
    if (!authOn) return
    if (!user.employeeId) throw new HttpError("没有登录身份（请求没带 account），请先登录", 403)
  }

  // ---------------------------------------------------------------- 设计系统管理 Skill（Skill 名就是「设计系统管理」）
  // 管理员的 Octo 按 /api/admin-skills 列表自动安装；包里的 config.json 写本服务地址，脚本带当前用户令牌调 /api/ws/<id>/local-draft*
  const ADMIN_SKILL = "设计系统管理"
  const adminSkillDir = cfg.adminSkillDir ?? resolve(cfg.resourcesKit, "..", "admin-skill")
  const originOf = (req: http.IncomingMessage) => {
    if (cfg.publicUrl) return cfg.publicUrl.replace(/\/+$/, "")
    const first = (v: string | string[] | undefined) => String(Array.isArray(v) ? v[0] : v ?? "").split(",")[0].trim()
    const proto = first(req.headers["x-forwarded-proto"]) || ((req.socket as { encrypted?: boolean }).encrypted ? "https" : "http")
    const host = first(req.headers["x-forwarded-host"]) || first(req.headers.host)
    return `${proto === "https" ? "https" : "http"}://${host}`
  }
  /** 门户代发的放行前缀：只收本域路径（/ 开头、不含 //、.、..、空白和查询串，不能只写 /），不合格的丢掉并记日志 */
  const relayAllowPaths = (Array.isArray(cfg.relayAllowPaths) ? cfg.relayAllowPaths : String(cfg.relayAllowPaths ?? "").split(/[,\s]+/))
    .map((x) => String(x).trim()).filter(Boolean)
    .filter((x) => {
      const ok = x.length > 1 && /^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/.test(x) && !x.includes("//") && !/(^|\/)\.{1,2}(\/|$)/.test(x)
      if (!ok) log.warn(`[ds-server] 门户代发放行前缀不合格，已忽略：${x}`)
      return ok
    })
  /** 本服务对外的完整地址（含接口前缀）：写进管理 Skill 包、Pixso 回调地址 */
  const serviceUrl = (req: http.IncomingMessage) => originOf(req) + BASE
  const adminSkillZip = (origin: string) => {
    if (!existsSync(join(adminSkillDir, "SKILL.md"))) throw new HttpError("服务端没有管理 Skill（resources/admin-skill）", 404)
    const files: Record<string, Uint8Array | string> = {}
    for (const [rel, bytes] of kit.readTree(adminSkillDir)) files[`${ADMIN_SKILL}/${rel}`] = bytes
    files[`${ADMIN_SKILL}/config.json`] = JSON.stringify({ server: origin }, null, 2) + "\n" // origin 已含接口前缀
    const zip = kit.zipFiles(files)
    return { zip, hash: createHash("sha256").update(zip).digest("hex").slice(0, 16) }
  }
  // ---------------------------------------------------------------- Pixso（src/pixso.ts）：每人授权、组件关联、导入设计稿
  const pixso = createPixso({ dataDir: cfg.dataDir, baseUrl: cfg.pixsoUrl, hosts, fetch: cfg.pixsoFetch, allowHttp: !!cfg.pixsoFetch })
  const managesAny = (user: User) =>
    isPlatformAdmin(user) || Object.keys(new RawStore(storeRoot, "octo", user.employeeId).registry().systems).some((id) => canManage(user, id))

  async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const url = new URL(req.url ?? "/", "http://localhost")
    const full = decodeURIComponent(url.pathname)
    // 接口前缀：去掉后按原来的路径分发；不带前缀的一律 404
    if (BASE && full !== BASE && !full.startsWith(BASE + "/")) throw new HttpError(`接口不存在（本服务的接口都在 ${BASE}/ 下）`, 404)
    const path = full.slice(BASE.length) || "/"
    const method = req.method ?? "GET"
    // 组件库取数脚本（内网替换点，见 resources/design-system-kit/site/fetch-subscribe.js 开头）：不缓存，替换后网站下次打开弹窗就用新的
    if (method === "GET" && path === "/fetch-subscribe.js") {
      const f = cfg.fetchSubscribeFile ?? join(cfg.resourcesKit, "site", "fetch-subscribe.js")
      return serveFile(res, resolve(f, ".."), basename(f))
    }
    // 门户代发配置（门户按它放行 ctx.fetch 的地址）+ 门户域名兜底（网站读不到上层门户时用）：不用登录
    if (method === "GET" && path === "/api/relay-config") {
      return send(res, 200, { allowPaths: relayAllowPaths, portalOrigin: originOf(req) })
    }
    if (method === "GET" && path === "/healthz") {
      const mysqlOk = db ? await db.ping() : null
      return send(res, mysqlOk === false ? 503 : 200, { ok: mysqlOk !== false, kit: kit.KIT_VERSION, mysql: mysqlOk === null ? "off" : mysqlOk ? "ok" : "down" })
    }

    // Pixso 组件预览图：按内容摘要命名、内容不变；网站里用 <img> 直接引用（带不了登录头），不要求登录
    const pvGet = path.match(/^\/pixso\/previews\/([a-f0-9]{64})\.png$/)
    if (pvGet && method === "GET") return serveFile(res, previews, `${pvGet[1]}.png`, "public, max-age=31536000, immutable")
    // Pixso 授权回调：浏览器从 Pixso 跳回来，不带我们的登录凭证，按 state 认人
    if (method === "GET" && path === "/pixso/oauth/callback") {
      const ok = await pixso.finish(url.searchParams.get("code") ?? "", url.searchParams.get("state") ?? "").then(() => true, (e: Error) => (log.warn("[ds-server] pixso oauth", e.message), false))
      res.writeHead(ok ? 200 : 400, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" })
      return res.end(`<!doctype html><meta charset="utf-8"><title>Pixso 连接</title><style>body{font:15px/1.8 -apple-system,system-ui;padding:56px;color:#191919}</style><h2>${ok ? "Pixso 已连接" : "Pixso 授权未完成"}</h2><p>${ok ? "回到 Octo 继续操作即可，这个页面可以关闭。" : "请回到 Octo 重新点击「连接 Pixso」。"}</p>`)
    }

    // 用户字段：查询串的 account / name（前端从 localStorage.userInfo 读）。不校验，没带就是匿名。
    // 带了名字的顺手记进名字缓存（ds_user），失败只打日志
    // 权限开关没开时，没带 account 的请求记为 anonymous（本机草稿、操作记录要有个归属）
    const asked = userFromQuery(url.searchParams)
    const user: User = authOn || asked.employeeId ? asked : { employeeId: ANONYMOUS }
    if (user.employeeId && user.name) void users.remember(user).catch((e: Error) => log.warn("[ds-server] 记录名字失败：", e.message))

    if (method === "GET" && path === "/api/me") {
      const name = user.name || (user.employeeId ? (await authorsOf([user.employeeId]))[0]?.name ?? "" : "")
      return send(res, 200, { employeeId: user.employeeId, name: name === user.employeeId ? "" : name, platformAdmin: !!user.employeeId && isPlatformAdmin(user) })
    }

    // ---------------------------------------------------------------- 管理台接口（导入、上架、封面、管理员）：只给平台管理员
    // 12-09：管理台和设计系统页由同一个后端统一管控，原来单独的 ds-admin-server 合并回这里（接口路径不变）
    if (path === "/admin-api" || path.startsWith("/admin-api/")) {
      // 管理台里的预览页（导入检查预览、当前发布版本的网站）和封面：iframe / <img> 里的子资源带不上用户字段，
      // 和 /ws/ 一样不设门槛（只读）；其余管理台接口只给平台管理员
      if ((method === "GET" || method === "HEAD") && /^\/admin-api\/(?:inspect\/[^/]+\/site\/|systems\/[^/]+\/releases\/[^/]+\/site\/|systems\/[^/]+\/cover$)/.test(path))
        return kit.handleServiceRequest(new kit.Store(storeRoot, "admin", user.employeeId, storeOpts), req, res, path.replace(/^\/admin-api/, "/api"))
      needUser(user)
      if (!isPlatformAdmin(user)) throw new HttpError("只有平台管理员能使用管理后台", 403)
      const pm = path.match(/^\/admin-api\/people(?:\/([^/]+))?$/)
      if (pm) return sendPeople(req, res, user, method, pm[1] === undefined ? undefined : decodeURIComponent(pm[1]))
      if (method === "GET" && path === "/admin-api/oplog") {
        const q = url.searchParams
        const entries = await oplog.list({ systemId: q.get("system") || undefined, actor: q.get("actor") || undefined, type: q.get("type") || undefined, before: Number(q.get("before")) || undefined, limit: Number(q.get("limit")) || undefined })
        return send(res, 200, { ok: true, entries, types: OP_TYPES })
      }
      // 每个请求一个 Store：操作记录写工号
      const st = new kit.Store(storeRoot, "admin", user.employeeId, storeOpts)
      if (method === "GET" || method === "HEAD") return kit.handleServiceRequest(st, req, res, path.replace(/^\/admin-api/, "/api"))
      // 写操作：记下改之前的登记表，成功后对比着写操作记录
      const before = new RawStore(storeRoot, "octo", user.employeeId).registry() as Registry
      const out = captureJson(res)
      await kit.handleServiceRequest(st, req, res, path.replace(/^\/admin-api/, "/api"))
      if (res.statusCode < 400) await recordAdmin(user, method, path, before, out())
      return
    }

    // ---------------------------------------------------------------- 设计系统列表（Octo「设计系统」页）
    if (method === "GET" && path === "/api/list") {
      const reg = new RawStore(storeRoot, "octo", user.employeeId).registry().systems as Record<string, { admins?: string[] }>
      const rows = await Promise.all(service(user).list(BASE).map(async (r) => ({ ...r, siteUrl: `${BASE}/ws/${encodeURIComponent(r.id)}/index.html`, authors: await authorsOf(reg[r.id]?.admins) })))
      return send(res, 200, { systems: rows })
    }

    // 管理 Skill：只列给管理员（能管理至少一个设计系统，或平台管理员）；地址里带内容摘要，内容或服务地址变了 Octo 才重新下载
    if (method === "GET" && path === "/api/admin-skills") {
      if (!managesAny(user)) return send(res, 200, { items: [] })
      const { hash } = adminSkillZip(serviceUrl(req))
      return send(res, 200, {
        items: [{ skillName: ADMIN_SKILL, name: "设计系统管理", description: "用 Agent 修改设计系统：改会话目录里的草稿、在本机校验和预览（发布由管理员在编辑页点按钮）", skillZipUrl: `${BASE}/api/admin-skills/${encodeURIComponent(ADMIN_SKILL)}.zip?v=${hash}` }],
      })
    }
    if (method === "GET" && path === `/api/admin-skills/${ADMIN_SKILL}.zip`) {
      if (!managesAny(user)) throw new HttpError("只有设计系统管理员能下载管理 Skill", 403)
      const { zip } = adminSkillZip(serviceUrl(req))
      res.writeHead(200, { "content-type": "application/zip", "content-disposition": `attachment; filename="admin-skill.zip"; filename*=UTF-8''${encodeURIComponent(ADMIN_SKILL)}.zip`, "cache-control": "no-store", "x-content-type-options": "nosniff" })
      return res.end(zip)
    }

    // ---------------------------------------------------------------- Pixso：状态、连接、读组件（关联用，管理员）、导入设计稿（所有人）
    if (path.startsWith("/api/pixso/")) {
      try {
        if (method === "GET" && path === "/api/pixso/status") return send(res, 200, { status: user.employeeId ? pixso.status(user.employeeId) : "disconnected" })
        needUser(user)
        if (method === "POST" && path === "/api/pixso/connect") return send(res, 200, await pixso.connect(user.employeeId, serviceUrl(req)))
        if (method === "POST" && path === "/api/pixso/resolve") {
          if (!managesAny(user)) throw new HttpError("只有设计系统管理员能关联 Pixso 组件", 403)
          return send(res, 200, { mapping: await pixso.resolve(user.employeeId, (await body(req)).url) })
        }
        if (method === "POST" && path === "/api/pixso/import") {
          const b = JSON.parse((await readBody(req, 16 * 1024 * 1024)).toString("utf8") || "{}")
          return send(res, 200, await pixso.importHtml(user.employeeId, { html: String(b.html ?? ""), targetUrl: String(b.targetUrl ?? "") }, (html) => measureWith(kit.openBrowser, html).then((m) => m ?? { height: 900, labels: [] })))
        }
      } catch (e) {
        if (e instanceof PixsoError) throw new HttpError(e.message, e.status)
        throw e
      }
      throw new HttpError("接口不存在", 404)
    }

    // ---------------------------------------------------------------- 仓库镜像（各端拉取已发布版本）
    if (method === "GET" && path === "/api/mirror") {
      const st = new RawStore(storeRoot, "octo", user.employeeId)
      const reg = st.registry()
      const systems = Object.entries(reg.systems)
        .filter(([, e]) => e.status !== "unpublished" && e.current)
        .map(([id, e]) => {
          const rel = st.release(id, e.current!)
          return { id, name: e.name, skillName: e.skillName, status: e.status, current: e.current, version: rel.version, note: rel.note, author: e.author ?? "", description: e.description ?? "" }
        })
      return send(res, 200, { default: reg.default ?? null, systems })
    }
    // Skill 包：发布版本的 Agent 包打成的 zip（解开是 <Skill 名>/SKILL.md…），Octo 按列表里的 skillZipUrl 下载安装
    const zip = path.match(/^\/api\/ws\/([a-z][a-z0-9-]*)\/releases\/(r\d+|current)\/skill\.zip$/)
    if (zip && method === "GET") {
      const st = new RawStore(storeRoot, "octo", user.employeeId)
      const entry = st.registry().systems[zip[1]]
      if (!entry || entry.status === "disabled") throw new HttpError("找不到这个设计系统", 404)
      const z = st.skillZip(zip[1], zip[2])
      res.writeHead(200, {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="${z.skillName}-${z.releaseId}.zip"`,
        "cache-control": zip[2] === "current" ? "no-store" : "private, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      })
      return res.end(readFileSync(z.path))
    }
    const rel = path.match(/^\/api\/ws\/([a-z][a-z0-9-]*)\/releases\/([\w-]+)\/(manifest|file)$/)
    if (rel && method === "GET") {
      const [, id, rid, what] = rel
      const files = releaseManifest(storeRoot, id, rid, manifests)
      if (what === "manifest") return send(res, 200, { id, releaseId: rid, files })
      const p = url.searchParams.get("path") ?? ""
      if (!files.some((f) => f.path === p)) throw new HttpError("文件不在这个版本里", 404)
      return serveFile(res, join(storeRoot, id, "releases", rid), p, "private, max-age=31536000, immutable")
    }

    // ---------------------------------------------------------------- Pixso 预览图上传（旧桌面端用，保留兼容）
    const pv = path.match(/^\/pixso\/previews\/([a-f0-9]{64})\.png$/)
    if (pv && method === "PUT") {
      needUser(user)
      const st = new RawStore(storeRoot, "octo", user.employeeId)
      if (!isPlatformAdmin(user) && !Object.keys(st.registry().systems).some((id) => canManage(user, id))) throw new HttpError("只有设计系统管理员能上传预览图", 403)
      const bytes = await readBody(req, 8 * 1024 * 1024)
      if (createHash("sha256").update(bytes).digest("hex") !== pv[1]) throw new HttpError("预览图内容和文件名不一致", 400)
      writeFileSync(join(previews, `${pv[1]}.png`), bytes)
      return send(res, 200, { ok: true })
    }

    // ---------------------------------------------------------------- 编辑数据包（12-11）：点「编辑」后下载到会话工作目录的 ds-draft-<id>/
    // 含：来源（当前发布版本）、edit.html / preview.html（网站外壳）、本机编辑引擎和工具包（编辑期间在本机生成预览，见 local-engine.ts）
    const ep = path.match(/^\/api\/ws\/([a-z][a-z0-9-]*)\/edit-package$/)
    if (ep && method === "GET") {
      const id = ep[1]
      needManage(user, id)
      const entry = registryEntry(user, id)
      if (!entry) throw new HttpError("找不到这个设计系统", 404)
      const b = local.base(mainStore(user), id)
      const shell = readFileSync(await service(user).siteShell(id))
      const engineDir = join(cfg.resourcesKit, "..", "local-engine")
      const asset = (f: string) => { if (!existsSync(f)) throw new HttpError(`后台缺少文件：${basename(f)}，请重新部署`, 500); return readFileSync(f).toString("base64") }
      const assets: Record<string, string> = {
          "edit.html": shell.toString("base64"),
          "preview.html": shell.toString("base64"),
          "engine/ds-local.mjs": asset(join(engineDir, "ds-local.mjs")),
          // 工具包：ds-kit-lib.mjs 和它要读的 schema/、templates/
          "engine/ds-kit-lib.mjs": asset(join(cfg.resourcesKit, "v2", "ds-kit-lib.mjs")),
          ...Object.fromEntries(["schema", "templates"].flatMap((d) => readdirSync(join(cfg.resourcesKit, "v2", d)).map((f) => [`engine/${d}/${f}`, asset(join(cfg.resourcesKit, "v2", d, f))]))),
      }
      // shell：编辑页 / 预览页 / 本机引擎这些「站点外壳」的版本。草稿目录已有时只按它判断要不要换外壳（不动 files/ 里的草稿）
      const shellHash = filesHash(Object.fromEntries(Object.entries(assets).map(([k, v]) => [k, Buffer.from(v, "base64")])))
      return send(res, 200, {
        meta: { id, baseRelease: b.baseRelease, baseHash: filesHash(b.files), registry: entry, pulledAt: new Date().toISOString(), shell: shellHash },
        files: encodeFiles(b.files),
        assets,
      })
    }

    // ---------------------------------------------------------------- 本机草稿：取发布版本来源、上传到工作区、取回、发布、丢弃（只给这个设计系统的管理员）
    const ld = path.match(/^\/api\/ws\/([a-z][a-z0-9-]*)\/local-draft(?:\/(base|publish))?$/)
    if (ld) {
      const [, id, op] = ld
      needManage(user, id)
      if (!registryEntry(user, id)) throw new HttpError("找不到这个设计系统", 404)
      if (op === "base" && method === "GET") {
        const b = local.base(mainStore(user), id)
        return send(res, 200, { baseRelease: b.baseRelease, hash: filesHash(b.files), files: encodeFiles(b.files) })
      }
      if (!op && method === "PUT") {
        const b = JSON.parse((await readBody(req, 48 * 1024 * 1024)).toString("utf8") || "{}")
        const r = local.load(mainStore(user), user.employeeId, id, decodeFiles(b.files), typeof b.baseRelease === "string" ? b.baseRelease : null)
        const v = local.validate(user.employeeId, id)
        return send(res, 200, { ...r, ok: v.ok, errors: v.errors, warnings: v.warnings })
      }
      if (!op && method === "GET") {
        const r = local.files(user.employeeId, id)
        return send(res, 200, { ...r, files: encodeFiles(r.files) })
      }
      if (!op && method === "DELETE") {
        local.discard(user.employeeId, id)
        return send(res, 200, { ok: true })
      }
      // 本机编辑引擎（编辑页点「发布」）把会话目录里的草稿整包交上来，按正式流程发布（最后发布的为准）。
      // 12-11 用户定：只能在编辑页点按钮发布，管理 Skill 不提供发布命令
      if (op === "publish" && method === "POST") {
        const b = JSON.parse((await readBody(req, 48 * 1024 * 1024)).toString("utf8") || "{}")
        local.load(mainStore(user), user.employeeId, id, decodeFiles(b.files), typeof b.baseRelease === "string" ? b.baseRelease : null)
        const v = local.validate(user.employeeId, id)
        if (!v.ok) throw new HttpError(`✗ 发布失败：草稿还有待修复的问题：${v.errors.slice(0, 3).map((e) => e.message).join("；")}`, 422)
        return send(res, 200, await publishLocal(user, id, String(b.note ?? "").trim().slice(0, 200)))
      }
      throw new HttpError("接口不存在", 404)
    }

    // 本机草稿的网站预览：/ws/<id>/local/<工号>/…（数据来自这个人的工作区）。
    // 网站里的数据文件、组件预览是相对路径的子资源，带不上查询参数，所以工号放在路径里；和 /ws/ 一样不设门槛（只读），
    // 编辑走 /api/ws/<id>/local-draft* 和带 x-ds-draft: local 的接口，那里按 account 判断是不是管理员。
    const lsite = path.match(/^\/ws\/([\w-]+)\/local\/([A-Za-z0-9_-]{1,64})\/(.*)$/)
    if (method === "GET" && lsite) {
      const [, id, owner, rel] = lsite
      if (!local.has(owner, id)) throw new HttpError("服务端没有这份草稿，请在 Octo 里重新打开设计系统页", 404)
      const ds = local.service(owner, (x) => canManageId(owner, x))
      if (!rel || rel === "index.html") return serveFile(res, resolve(await ds.siteShell(id), ".."), "index.html")
      if (rel.startsWith("data/")) return serveFile(res, await ds.siteData(id), rel.slice(5))
      throw new HttpError("文件不存在", 404)
    }

    // ---------------------------------------------------------------- 设计系统网站（外壳 + 草稿预览数据 + 封面）
    const site = path.match(/^\/ws\/([\w-]+)\/(.*)$/)
    if (method === "GET" && site) {
      const ds = service(user)
      if (!ds.has(site[1])) throw new HttpError("找不到这个设计系统", 404)
      if (site[2] === "cover") {
        const f = ds.coverFile(site[1])
        if (!f) throw new HttpError("还没有封面", 404)
        return serveFile(res, resolve(f, ".."), basename(f))
      }
      if (!site[2] || site[2] === "index.html") return serveFile(res, resolve(await ds.siteShell(site[1]), ".."), "index.html")
      if (site[2].startsWith("data/")) return serveFile(res, await ds.siteData(site[1]), site[2].slice(5))
      throw new HttpError("文件不存在", 404)
    }

    // ---------------------------------------------------------------- 设计系统页的管理接口（和单机版 Octo 桌面端同一套）
    const structure = path.match(/^\/api\/ws\/([\w-]+)\/structure$/)
    if (structure && method === "POST") return send(res, 200, await siteService(user, req, structure[1]).structural(structure[1], await body(req)))
    const w10 = path.match(/^\/api\/ws\/([\w-]+)\/(draft|edits|rollback)$/)
    if (w10) {
      const ds = siteService(user, req, w10[1])
      if (method === "GET" && w10[2] === "draft") return send(res, 200, ds.draftData(w10[1]))
      if (method === "PUT" && w10[2] === "edits") return send(res, 200, await ds.saveEdits(w10[1], await body(req)))
      // 回滚改的是正式发布指针，不是草稿
      if (method === "POST" && w10[2] === "rollback") {
        needManage(user, w10[1])
        if (!isLocal(req)) throw new HttpError("请在 Octo 的设计系统页里回滚", 403)
        const from = currentVersion(user, w10[1])
        const out = await service(user).rollback(w10[1], String((await body(req)).releaseId))
        const to = currentVersion(user, w10[1])
        await record(user.employeeId, { type: "回滚", systemId: w10[1], systemName: sysName(user, w10[1]), summary: `回滚到 V${to}`, details: [`当前版本：V${from} → V${to}`] })
        return send(res, 200, out)
      }
    }
    const pview = path.match(/^\/api\/ws\/([\w-]+)\/pending\/([\w-]+)\/preview$/)
    if (pview && method === "GET") {
      needManage(user, pview[1])
      return send(res, 200, siteService(user, req, pview[1]).pendingPreview(pview[1], pview[2]))
    }
    const pend = path.match(/^\/api\/ws\/([\w-]+)\/pending\/([\w-]+)\/(accept|reject)$/)
    if (pend && method === "POST") {
      const ds = siteService(user, req, pend[1])
      return send(res, 200, pend[3] === "accept" ? await ds.acceptPending(pend[1], pend[2]) : await ds.rejectPending(pend[1], pend[2]))
    }
    // 预览打点：设计系统网站每打开一次记一次（不区分是否同一人），返回最新的预览数
    const view = path.match(/^\/api\/ws\/([\w-]+)\/view$/)
    if (view && method === "POST") {
      if (!registryEntry(user, view[1])) throw new HttpError("找不到这个设计系统", 404)
      // 匿名打开不记，只返回当前预览数
      if (!user.employeeId) return send(res, 200, { views: (await views.counts())[view[1]] ?? 0 })
      return send(res, 200, { views: await views.record(view[1], user.employeeId) })
    }
    const ws = path.match(/^\/api\/ws\/([\w-]+)\/(state|publish)$/)
    if (ws && method === "GET" && ws[2] === "state") {
      const st = await siteService(user, req, ws[1]).state(ws[1])
      // 改动记录、发布记录里的工号 → 名字（和作者同一个来源），网站上显示名字，鼠标悬停看工号
      const s = st as { changes?: { by?: string }[]; releases?: { by?: string }[]; pending?: { by?: string }[] }
      const ids = [...(s.changes ?? []), ...(s.releases ?? []), ...(s.pending ?? [])].map((x) => x.by ?? "")
      const people = Object.fromEntries((await authorsOf(ids)).map((p) => [p.employeeId, { name: p.name, avatar: p.avatar }]))
      // manageable：这个人能不能编辑（只读的详情页据此显示「编辑」按钮，点了进编辑会话；只读实例的 canManage 恒为 false）
      return send(res, 200, { ...st, manageable: canManage(user, ws[1]), authors: await authorsOf(registryEntry(user, ws[1])?.admins), views: (await views.counts())[ws[1]] ?? 0, people })
    }
    if (ws && method === "PUT" && ws[2] === "state") {
      const b = await body(req)
      return send(res, 200, await siteService(user, req, ws[1]).saveDraft(ws[1], { mappings: cleanMappings(b.mappings, hosts, cfg.pixsoAllowHttp === true), expectedRevision: b.expectedRevision }))
    }
    if (ws && method === "POST" && ws[2] === "publish") {
      if (!isLocal(req)) throw new HttpError("请在 Octo 的设计系统页里发布（草稿在本机）", 403)
      const b = await body(req)
      // 网站发布：工作区里就是本机草稿（打开时已上传、改完已写回本机），整包发布
      siteService(user, req, ws[1])
      const out = await publishLocal(user, ws[1], String(b.note ?? "").trim().slice(0, 200))
      return send(res, 200, { ...out, localDraftReset: true })
    }
    throw new HttpError("接口不存在", 404)
  }

  const server = http.createServer((req, res) =>
    handle(req, res).catch((error: Error & { status?: number; code?: string }) => {
      const status = error instanceof HttpError || error instanceof DsHttpError ? error.status : typeof error.status === "number" ? error.status : 500
      if (status >= 500) log.error("[ds-server]", error)
      if (!res.headersSent) send(res, status, { error: error.message, ...(error.code ? { code: error.code } : {}) })
    }),
  )
  // 管理台上传设计系统包可能较大、导入检查要做浏览器渲染：请求超时从 Node 默认的 5 分钟放宽到 15 分钟
  server.requestTimeout = 15 * 60_000
  await new Promise<void>((done, fail) => {
    server.once("error", (e) => { void db?.close(); fail(e) })
    server.listen(cfg.port, cfg.host, () => done())
  })
  const address = server.address()
  const port = typeof address === "object" && address ? address.port : cfg.port
  log.log(`[ds-server] 已启动 http://${cfg.host}:${port}  数据目录 ${cfg.dataDir}  工具包 ${kit.KIT_VERSION}  存储 ${db ? "MySQL + 本地文件" : "仅本地文件"}`)
  return { port, server, stop: () => new Promise<void>((r) => server.close(() => { void (db?.close() ?? Promise.resolve()).finally(() => r()) })) }
}

/** 测试和联调用：把仓库里已有的设计系统写给 Logger 看 */
export const _internal = { releaseManifest, cleanMappings, validId }
