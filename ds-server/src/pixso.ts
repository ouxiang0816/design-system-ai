// Pixso 云端（12-09 解耦：原来在 Octo 桌面端，搬到后台）。
// Pixso 授权问题一律用 409（没连接、授权过期），不和平台登录的 401 混在一起
//   · 每人各自授权：OAuth（动态登记客户端 + PKCE），回调地址是本服务的 /pixso/oauth/callback；令牌按工号存在数据目录（0600）。
//   · 关联：读 Pixso 组件（eval_script），取名称、变体、尺寸和预览图，写成组件的 design.pixso。
//   · 导入：原型 HTML（样式已内联）→ code_to_design 生成设计稿 → 带关联的元素替换成真实组件实例（eval_script）。
// 内网私有部署的 Pixso：DS_PIXSO_URL（如 https://pixso.example.intra），默认公网 https://pixso.cn。
import { createHash, randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export class PixsoError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}
export type PixsoMapping = {
  url: string; fileKey: string; nodeId: string; componentKey?: string; designName: string; library?: string; nodeType?: string
  width?: number; height?: number; variantCount?: number; variants?: Array<{ id: string; name: string; key?: string }>; previewUrl?: string; readAt?: string
}
type Client = { client_id: string; redirect_uri: string }
type Tokens = { access_token: string; refresh_token?: string; expires_at?: number }
type Pending = { employeeId: string; verifier: string; createdAt: number; redirect_uri: string }
type Fetch = (url: string | URL, init?: RequestInit) => Promise<Response>

export type PixsoOptions = {
  dataDir: string
  /** Pixso 地址，默认 https://pixso.cn */
  baseUrl?: string
  /** 允许的 Pixso 链接域名 */
  hosts: RegExp
  /** 测试用：替换网络请求；也允许 http 的 Pixso 地址 */
  fetch?: Fetch
  allowHttp?: boolean
}

const b64url = (buffer: Buffer) => buffer.toString("base64url")
const sha = (s: string) => createHash("sha256").update(s).digest("hex")

export function createPixso(opts: PixsoOptions) {
  const BASE = (opts.baseUrl ?? "https://pixso.cn").replace(/\/+$/, "")
  const HOST = new URL(BASE).hostname
  const MCP = `${BASE}/mcp`
  const root = join(opts.dataDir, "pixso-auth")
  const previews = join(opts.dataDir, "pixso-previews")
  mkdirSync(join(root, "users"), { recursive: true, mode: 0o700 })
  mkdirSync(join(root, "pending"), { recursive: true, mode: 0o700 })
  mkdirSync(previews, { recursive: true })
  const doFetch: Fetch = opts.fetch ?? ((u, i) => fetch(u, i))

  const readJson = <T,>(file: string, fallback: T): T => { try { return JSON.parse(readFileSync(file, "utf8")) as T } catch { return fallback } }
  const writeJson = (file: string, value: unknown) => {
    const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`
    writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 })
    renameSync(tmp, file)
  }
  const userFile = (emp: string) => join(root, "users", `${sha(emp).slice(0, 32)}.json`)
  const pendingFile = (state: string) => join(root, "pending", `${sha(state).slice(0, 32)}.json`)

  async function pixsoFetch(url: string, init: RequestInit = {}) {
    const target = new URL(url)
    if ((target.protocol !== "https:" && !(opts.allowHttp && target.protocol === "http:")) || target.hostname !== HOST) throw new Error("Pixso 请求地址不在配置的范围内")
    return doFetch(target, { ...init, redirect: "error", signal: init.signal ?? AbortSignal.timeout(40_000) })
  }
  let metadata: { authorization_endpoint: string; token_endpoint: string; registration_endpoint: string } | undefined
  async function oauthMetadata() {
    metadata ??= (await pixsoFetch(`${BASE}/.well-known/oauth-authorization-server`).then((r) => r.json())) as typeof metadata
    return metadata!
  }

  function status(emp: string) {
    const u = readJson<{ tokens?: Tokens }>(userFile(emp), {})
    return u.tokens?.access_token ? "connected" : "disconnected"
  }

  /** 开始授权：返回要在浏览器里打开的授权页地址 */
  async function connect(emp: string, origin: string) {
    const meta = await oauthMetadata()
    const redirect_uri = `${origin}/pixso/oauth/callback`
    let client = readJson<Client | null>(join(root, "client.json"), null)
    if (!client || client.redirect_uri !== redirect_uri) {
      const response = await pixsoFetch(meta.registration_endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_name: "设计系统平台", redirect_uris: [redirect_uri], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", scope: "mcp:connect" }),
      })
      const body = (await response.json().catch(() => ({}))) as { client_id?: string }
      if (!response.ok || !body.client_id) throw new PixsoError("Pixso 未能登记客户端，请稍后重试", 502)
      client = { client_id: body.client_id, redirect_uri }
      writeJson(join(root, "client.json"), client)
    }
    const verifier = b64url(randomBytes(32))
    const state = b64url(randomBytes(24))
    writeJson(pendingFile(state), { employeeId: emp, verifier, createdAt: Date.now(), redirect_uri } satisfies Pending)
    const url = new URL(meta.authorization_endpoint)
    Object.entries({ response_type: "code", client_id: client.client_id, redirect_uri, code_challenge: b64url(createHash("sha256").update(verifier).digest()), code_challenge_method: "S256", state, scope: "mcp:connect", resource: MCP })
      .forEach(([k, v]) => url.searchParams.set(k, v))
    return { status: "authorizing", authorizeUrl: url.href }
  }

  async function tokenRequest(params: Record<string, string>): Promise<Tokens> {
    const meta = await oauthMetadata()
    const response = await pixsoFetch(meta.token_endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ ...params, resource: MCP }).toString(),
    })
    const body = (await response.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number }
    if (!response.ok || !body.access_token) throw new PixsoError("Pixso 授权未完成，请重新连接", 409)
    return { access_token: body.access_token, refresh_token: body.refresh_token, expires_at: body.expires_in ? Date.now() + body.expires_in * 1000 : undefined }
  }

  /** 授权回调（浏览器从 Pixso 跳回来，没有我们的登录凭证：按 state 找到是谁发起的） */
  async function finish(code: string, state: string) {
    if (!code || !state) throw new PixsoError("授权校验失败")
    const file = pendingFile(state)
    const pending = readJson<Pending | null>(file, null)
    rmSync(file, { force: true })
    if (!pending || Date.now() - pending.createdAt > 600_000) throw new PixsoError("授权校验失败或已过期")
    const client = readJson<Client | null>(join(root, "client.json"), null)
    if (!client) throw new PixsoError("授权校验失败")
    const tokens = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: pending.redirect_uri, client_id: client.client_id, code_verifier: pending.verifier })
    writeJson(userFile(pending.employeeId), { tokens })
    sessions.delete(pending.employeeId)
  }

  async function accessToken(emp: string, forceRefresh = false) {
    const u = readJson<{ tokens?: Tokens }>(userFile(emp), {})
    if (!u.tokens?.access_token) throw new PixsoError("尚未连接 Pixso 账号，请先点「连接 Pixso」完成授权", 409)
    const expiring = u.tokens.expires_at && u.tokens.expires_at - 60_000 < Date.now()
    if (!forceRefresh && !expiring) return u.tokens.access_token
    const client = readJson<Client | null>(join(root, "client.json"), null)
    if (!u.tokens.refresh_token || !client) {
      rmSync(userFile(emp), { force: true })
      throw new PixsoError("Pixso 授权已过期，请重新连接", 409)
    }
    const tokens = await tokenRequest({ grant_type: "refresh_token", refresh_token: u.tokens.refresh_token, client_id: client.client_id }).catch((e: Error) => {
      rmSync(userFile(emp), { force: true })
      throw new PixsoError(e.message, 409)
    })
    writeJson(userFile(emp), { tokens: { ...tokens, refresh_token: tokens.refresh_token ?? u.tokens.refresh_token } })
    return tokens.access_token
  }

  // ---------------------------------------------------------------- Pixso MCP（HTTP，JSON-RPC）：每人一个会话，同一人的调用排队
  type Rpc = { id?: number; result?: unknown; error?: { message?: string } }
  const sessions = new Map<string, string>()
  const queues = new Map<string, Promise<unknown>>()
  let rpcId = 0
  async function readRpc(response: Response, id: number): Promise<Rpc> {
    if (response.headers.get("content-type")?.includes("application/json")) return (await response.json()) as Rpc
    const text = await response.text()
    const found = text.replace(/\r\n/g, "\n").split("\n\n")
      .map((ev) => ev.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n"))
      .filter(Boolean).map((d) => JSON.parse(d) as Rpc).find((m) => m.id === id)
    if (!found) throw new Error("Pixso 返回内容不完整")
    return found
  }
  async function rpc(emp: string, method: string, params?: unknown, notify = false, retried = false): Promise<unknown> {
    const id = ++rpcId
    const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${await accessToken(emp)}` }
    const sid = sessions.get(emp)
    if (sid) headers["mcp-session-id"] = sid
    const response = await pixsoFetch(MCP, { method: "POST", headers, signal: AbortSignal.timeout(120_000), body: JSON.stringify({ jsonrpc: "2.0", ...(notify ? {} : { id }), method, ...(params === undefined ? {} : { params }) }) })
    if (response.status === 401 && !retried) {
      await accessToken(emp, true)
      return rpc(emp, method, params, notify, true)
    }
    if (response.status === 404 && sid && !retried) {
      sessions.delete(emp)
      await initialize(emp)
      return rpc(emp, method, params, notify, true)
    }
    if (!response.ok) throw new PixsoError(`Pixso 云端请求失败（${response.status}）`, 502)
    const s = response.headers.get("mcp-session-id")
    if (s) sessions.set(emp, s)
    if (notify) return
    const message = await readRpc(response, id)
    if (message.error) throw new PixsoError(message.error.message || "Pixso 云端处理失败", 502)
    return message.result
  }
  async function initialize(emp: string) {
    await rpc(emp, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "ds-server", version: "0.1.0" } })
    await rpc(emp, "notifications/initialized", undefined, true)
  }
  function callTool(emp: string, name: string, args: Record<string, unknown>) {
    const prev = queues.get(emp) ?? Promise.resolve()
    const task = prev.then(async () => {
      if (!sessions.get(emp)) await initialize(emp)
      const result = (await rpc(emp, "tools/call", { name, arguments: args })) as { content?: Array<{ type: string; text?: string }>; isError?: boolean }
      const text = result.content?.filter((c) => c.type === "text").map((c) => c.text).join("\n") ?? ""
      if (result.isError) throw new PixsoError(text || `Pixso ${name} 调用失败`, 502)
      return text
    })
    queues.set(emp, task.catch(() => {}))
    return task
  }

  function parseLink(value: unknown) {
    let url: URL
    try { url = new URL(String(value ?? "").trim()) } catch { throw new PixsoError("请输入完整的 HTTPS Pixso 链接") }
    if ((url.protocol !== "https:" && !(opts.allowHttp && url.protocol === "http:")) || url.username || url.password || !(opts.hosts.test(url.hostname) || url.hostname === HOST))
      throw new PixsoError("仅接受 HTTPS Pixso 链接")
    const fileKey = url.pathname.match(/\/(?:app\/)?(?:design|editor)\/([A-Za-z0-9_-]+)(?:\/|$)/)?.[1]
    const nodeId = decodeURIComponent(url.searchParams.get("item-id") || url.searchParams.get("node-id") || "")
    if (!fileKey) throw new PixsoError("链接里没有 Pixso 文件信息")
    return { url: url.toString(), fileKey, nodeId }
  }

  const readScript = (fileKey: string, nodeId: string) => `const fileKey=pixso.fileKey;const documentName=pixso.root.name;if(fileKey!==${JSON.stringify(fileKey)})return {fileKey,documentName,node:null};
const n=await pixso.getNodeByIdAsync(${JSON.stringify(nodeId)});
function describe(n){return n?{id:n.id,name:n.name,type:n.type,key:n.key,width:n.width,height:n.height,mainComponent:n.type==='INSTANCE'&&n.mainComponent?{id:n.mainComponent.id,key:n.mainComponent.key,name:n.mainComponent.name}:undefined,children:(n.children||[]).filter(c=>c.type==='COMPONENT').map(c=>({id:c.id,name:c.name,key:c.key}))}:null}
const node=describe(n);if(!n||!['COMPONENT_SET','COMPONENT','INSTANCE'].includes(n.type))return {fileKey,documentName,node};
const bytes=await n.exportAsync({format:'PNG'});return {fileKey,documentName,node,image:pixso.base64Encode(bytes)}`

  /** 读 Pixso 组件，生成关联（预览图存到本服务，所有人可看） */
  async function resolve(emp: string, value: unknown): Promise<PixsoMapping> {
    const link = parseLink(value)
    if (!/^\d+:\d+$/.test(link.nodeId)) throw new PixsoError("需要包含具体组件节点的链接：在 Pixso 里选中组件后再复制链接")
    const text = await callTool(emp, "eval_script", { file_key: link.fileKey, script: readScript(link.fileKey, link.nodeId) })
    type Node = { id: string; name: string; type: string; key?: string; width?: number; height?: number; mainComponent?: { key?: string }; children?: Array<{ id: string; name: string; key?: string }> }
    let data: { fileKey: string; documentName: string; node: Node | null; image?: string }
    try { data = JSON.parse(text) } catch { throw new PixsoError(`Pixso 返回的组件信息无法识别：${text.slice(0, 200)}`, 502) }
    if (data.fileKey !== link.fileKey) throw new PixsoError("Pixso 返回的文件与链接不一致，已停止关联", 502)
    const node = data.node
    if (!node || node.id !== link.nodeId) throw new PixsoError(`找不到节点 ${link.nodeId}，请确认链接和账号的文件权限`, 404)
    if (!["COMPONENT_SET", "COMPONENT", "INSTANCE"].includes(node.type)) throw new PixsoError(`「${node.name}」是 ${node.type}，请复制组件、组件集或组件实例的链接`)
    const bytes = Buffer.from(data.image ?? "", "base64")
    if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new PixsoError("没有拿到组件预览图，请重试", 502)
    const file = createHash("sha256").update(bytes).digest("hex") + ".png"
    if (!existsSync(join(previews, file))) writeFileSync(join(previews, file), bytes)
    const variants = (node.children ?? []).map((c) => ({ id: c.id, name: c.name, ...(c.key ? { key: c.key } : {}) }))
    return {
      url: link.url, fileKey: link.fileKey, nodeId: node.id, componentKey: node.key || node.mainComponent?.key, designName: node.name, library: data.documentName,
      nodeType: node.type, width: node.width, height: node.height, variantCount: node.type === "COMPONENT_SET" ? variants.length : undefined, variants,
      previewUrl: `/pixso/previews/${file}`, readAt: new Date().toISOString(),
    }
  }

  /** 给带 data-pixso-* 的元素编号（slot），便于转成设计稿后定位 */
  function markSlots(html: string) {
    const slots: Array<{ slot: string; fileKey: string; nodeId: string; componentKey?: string; name?: string; component?: string; hints: string[] }> = []
    const out = html.replace(/<([a-zA-Z][\w-]*)(\s[^>]*?data-pixso-node-id=[^>]*)>/g, (_whole, tag: string, attrs: string) => {
      const attr = (name: string) => attrs.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]
      const slot = `dsm-slot-${slots.length + 1}`
      // 变体线索：类名去掉前缀后的词（gts-secondary → secondary），用来在组件集里挑对应变体
      const hints = (attr("class") ?? "").split(/\s+/).map((c) => c.replace(/^[a-z]+-/, "").toLowerCase()).filter((c) => c.length > 1)
      slots.push({ slot, fileKey: attr("data-pixso-file-key") ?? "", nodeId: attr("data-pixso-node-id") ?? "", componentKey: attr("data-pixso-component-key"), name: attr("data-pixso-name"), component: attr("data-ds-component"), hints })
      return `<${tag}${attrs} id="${slot}" data-name="${slot}">`
    })
    return { html: out, slots }
  }

  /**
   * 导入：HTML（样式已内联，由宿主给出）→ 设计稿 → 替换组件实例。
   * measure：离屏渲染量页面高度和每个带关联元素的文字（按文档顺序，与 slot 编号一致）；没有浏览器时按 900 高、无文字。
   */
  async function importHtml(emp: string, input: { html: string; targetUrl: string }, measure?: (html: string) => Promise<{ height: number; labels: string[][] }>) {
    const target = parseLink(input.targetUrl)
    if (typeof input.html !== "string" || !input.html.trim()) throw new PixsoError("没有原型内容")
    const { html, slots: found } = markSlots(input.html)
    const page = (await measure?.(input.html).catch(() => undefined)) ?? { height: 900, labels: [] }
    const slots = found.map((s, i) => ({ ...s, labels: page.labels[i] ?? [] }))
    const steps: string[] = [`原型中带组件关联的元素：${slots.length} 个；页面高度 ${page.height}px`]
    const created = await callTool(emp, "code_to_design", { file_key: target.fileKey, htmlStr: html, width: 1440, height: page.height })
    steps.push("✓ 已把 HTML 转成 Pixso 设计稿")
    const rootIds = [...new Set(created.match(/\b\d+:\d+\b/g) ?? [])].slice(0, 20)
    const replaced = slots.length ? JSON.parse(await callTool(emp, "eval_script", { file_key: target.fileKey, script: replaceScript(slots, rootIds) })) : { results: [] }
    const results = replaced.results as Array<{ slot: string; status: string; mainName?: string; error?: string }>
    const ok = results.filter((r) => r.status === "instance").length
    const kept = results.filter((r) => r.status === "kept-icon-only").length
    steps.push(`✓ 已替换为组件实例：${ok} / ${slots.length}${kept ? `；${kept} 个纯图标按钮组件库没有对应变体，保留原型渲染` : ""}`)
    return { steps, slots: slots.map(({ slot, nodeId, name, component }) => ({ slot, nodeId, name, component })), results, fileUrl: `${BASE}/app/design/${target.fileKey}` }
  }

  return { status, connect, finish, resolve, importHtml, parseLink, previews, markSlots }
}
export type Pixso = ReturnType<typeof createPixso>

/** 设计稿里把占位元素换成组件实例的脚本（在 Pixso 里执行；和原来 Octo 桌面端的一样） */
function replaceScript(slots: unknown[], rootIds: string[]) {
  return `const slots=${JSON.stringify(slots)};const page=pixso.currentPage;const rootIds=${JSON.stringify(rootIds)};
const found=(await Promise.all(rootIds.map(id=>pixso.getNodeByIdAsync(id)))).filter(Boolean);
const roots=found.length?found:page.children.slice(-1);const all=roots.flatMap(r=>[r,...(r.findAll?r.findAll(()=>true):[])]);
const out=[];for(const s of slots){const holder=all.find(n=>n.name===s.slot||n.name.includes(s.slot));
 if(!holder){out.push({slot:s.slot,status:'not-found'});continue}
 const parts=v=>v.name.toLowerCase().split(/,\\s*/);
 const n=s.labels.length;
 const pick=set=>{const vs=set.children||[],def=set.defaultVariant||vs[0];if(!def)return null;const base=parts(def);
  const num=v=>{const x=parts(v).map(p=>Number(p.split('=')[1])).filter(x=>Number.isFinite(x));return x.length?x[0]:null};
  const score=v=>{const k=num(v);return [s.hints.filter(h=>parts(v).some(p=>p.endsWith('='+h))).length,k===null||n<2?0:k>=n?-k:-1000,parts(v).filter(p=>base.includes(p)).length]};
  return vs.map(v=>({v,sc:score(v)})).sort((a,b)=>b.sc[0]-a.sc[0]||b.sc[1]-a.sc[1]||b.sc[2]-a.sc[2])[0].v};
 let main=null;try{if(s.fileKey===pixso.fileKey){const n=await pixso.getNodeByIdAsync(s.nodeId);main=n&&n.type==='COMPONENT_SET'?pick(n):n&&n.type==='INSTANCE'?n.mainComponent:n}
  if(!main&&s.componentKey){try{main=await pixso.importComponentByKeyAsync(s.componentKey)}catch(e){const set=await pixso.importComponentSetByKeyAsync(s.componentKey);main=set&&pick(set)}}}catch(e){out.push({slot:s.slot,status:'import-failed',error:String(e&&e.message||e).split('\\n')[0]});continue}
 if(!main||main.type!=='COMPONENT'){out.push({slot:s.slot,status:'no-component'});continue}
 if(!n&&main.findAll(t=>t.type==='TEXT'&&t.visible).length){holder.name=s.slot+'（纯图标，组件库无对应变体，保留原型渲染）';out.push({slot:s.slot,status:'kept-icon-only',variant:main.name});continue}
 const inst=main.createInstance();const parent=holder.parent;const index=parent.children.indexOf(holder);parent.insertChild(index,inst);inst.x=holder.x;inst.y=holder.y;
 try{if('layoutPositioning' in holder)inst.layoutPositioning=holder.layoutPositioning}catch(e){}
 let texts=0,hidden=0;try{const dst=inst.findAll(t=>t.type==='TEXT'&&t.visible);
  for(let i=0;i<Math.min(n,dst.length);i++){const f=dst[i].fontName;if(f&&f!==pixso.mixed){await pixso.loadFontAsync(f);dst[i].characters=s.labels[i];texts++}}
  if(n>=2)for(let i=n;i<dst.length;i++){const item=dst[i].parent&&dst[i].parent!==inst?dst[i].parent:dst[i];item.visible=false;hidden++}}catch(e){}
 inst.name=(s.name||main.name);holder.visible=false;holder.name=s.slot+'（原 HTML 渲染，已由组件实例替换）';
 out.push({slot:s.slot,status:'instance',instanceId:inst.id,mainKey:main.key,mainName:main.name,variant:main.name,texts,hidden})}
return {created:roots.map(r=>({id:r.id,name:r.name})),results:out}`
}

/** 原型页面测量（服务器上的无头浏览器）：页面高度、每个带关联元素的文字。外部请求一律不发，脚本不执行。 */
export async function measureWith(openBrowser: () => Promise<{ newPage: (o?: object) => Promise<any>; close: () => Promise<void> } | undefined>, html: string) {
  const browser = await openBrowser()
  if (!browser) return undefined
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false })
    await page.route?.("**/*", (r: any) => (/^(data|about|blob):/.test(r.request().url()) ? r.continue() : r.abort()))
    await page.setContent(html)
    return (await page.evaluate(() => {
      const own = (el: Element) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => (n.textContent ?? "").trim()).join(" ").trim()
      const labels = [...document.querySelectorAll("[data-pixso-node-id]")].map((el) => {
        const items = [...el.children].filter((c) => ((c as HTMLElement).innerText || "").trim())
        if (items.length >= 2) return items.map((c) => own(c) || ((c as HTMLElement).innerText || "").trim()).filter(Boolean)
        const text = ((el as HTMLElement).innerText || "").trim()
        return text ? [text] : []
      })
      const vh = window.innerHeight
      const inner = [...document.querySelectorAll("*")]
        .filter((e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll|hidden/.test(getComputedStyle(e).overflowY))
        .map((e) => e.scrollHeight - e.clientHeight)
      const height = Math.max(document.documentElement.scrollHeight, vh + (inner.length ? Math.max(...inner) : 0))
      return { height: Math.min(Math.ceil(height), 8000), labels }
    })) as { height: number; labels: string[][] }
  } finally {
    await browser.close()
  }
}

