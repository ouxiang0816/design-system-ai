// Design-system tools for Agents over MCP (spec §13.2), stdio JSON-RPC, no extra dependencies.
//   read  — every Make session: guide, tokens, components, patterns, install assets, page check (always the current release)
//   admin — management sessions: read + draft source, validate, propose (queued in draft.pending for an admin to accept)
// Run: ds-kit mcp --store <ds-store> [--tools read|admin] [--by <who>]
//
// 远程管理模式（多人部署，设计系统仓库在后台服务器上）：设 DS_ADMIN_REMOTE=1。
//   · 读取工具照旧读 --store（桌面端同步下来的本地只读镜像，只有已发布版本）。
//   · 管理工具（ds_get_source / ds_validate / ds_propose / ds_link_pixso）不碰本地仓库，
//     改为调用 DS_DSM_URL（桌面端本机服务）上的 /api/ws/<id>/admin/*；桌面端带上用户的登录凭证转发给后台，
//     是否是管理员由后台按工号判断（这里不再查本机 permissions.json）。
import { spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { createInterface } from "node:readline"
import { Store, type Pending } from "../store/store.ts"
import { DsError } from "../store/fsx.ts"
import { canManage } from "../store/permissions.ts"
import { KIT_VERSION } from "../core/version.ts"

type Json = Record<string, unknown>
type Tool = { name: string; description: string; inputSchema: Json; admin?: boolean; run: (a: Json) => Promise<string> | string }

const S = (description: string) => ({ type: "string", description })
const SYSTEM = { system: S("设计系统 id（如 gts）；不填用默认设计系统") }

/** 远程管理模式：管理工具通过桌面端本机服务转发到后台（见文件开头）。 */
export const adminRemote = () => process.env.DS_ADMIN_REMOTE === "1"
async function remoteCall<T>(method: "GET" | "POST", p: string, body?: unknown): Promise<T> {
  const base = process.env.DS_DSM_URL, token = process.env.DS_DSM_TOKEN
  if (!base || !token) throw new DsError("UNAVAILABLE", "管理工具需要 Octo 桌面端转发到设计系统后台；请重启 Octo 后再试")
  const res = await fetch(`${base}${p}`, { method, headers: { "content-type": "application/json", "x-dsm-token": token }, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: string; errors?: { code: string; message: string }[] }
  if (!res.ok) {
    const first = data.errors?.[0]
    const code = res.status === 403 ? "FORBIDDEN" : res.status === 401 ? "UNAUTHORIZED" : first?.code ?? "REMOTE"
    throw new DsError(code, first?.message ?? data.error ?? `后台返回 ${res.status}`, res.status)
  }
  return data as T
}
const adminPath = (id: string, op: string) => `/api/ws/${encodeURIComponent(id)}/admin/${op}`

export function createTools(storeRoot: string, opts: { by?: string } = {}) {
  const store = new Store(storeRoot, "octo", opts.by ?? "agent")
  const read = (p: string) => readFileSync(p, "utf8")
  const sys = (a: Json) => {
    if (adminRemote() && typeof a.system === "string" && /^[a-z][a-z0-9-]*$/.test(a.system)) return a.system
    const reg = store.registry()
    const id = (a.system as string) || reg.default || Object.keys(reg.systems)[0]
    if (!id || !reg.systems[id]) throw new DsError("NOT_FOUND", `没有设计系统 ${a.system ?? ""}；可用：${Object.keys(reg.systems).join("、") || "无"}`)
    if (reg.systems[id].status === "disabled") throw new DsError("DISABLED", `设计系统 ${id} 已停用`)
    return id
  }
  const current = (id: string) => {
    const rid = store.pointer(id)?.current
    if (!rid) throw new DsError("NOT_PUBLISHED", `设计系统 ${id} 还没有发布`)
    const root = path.join(storeRoot, id, "releases", rid)
    return { rid, version: store.release(id, rid).version, agent: path.join(root, "agent"), site: path.join(root, "site"), docs: existsSync(path.join(root, "docs")) ? path.join(root, "docs") : path.join(root, "agent") }
  }
  const json = (p: string) => JSON.parse(read(p))
  const components = (id: string) => {
    const r = current(id)
    const ix = json(path.join(r.site, "components/index.json")) as { items: string[] }
    return ix.items.flatMap((p) => {
      const spec = json(path.join(r.site, "components", p))
      // W11: deprecated components stay in the styles (old pages) but are not offered for new pages
      if (spec.status === "deprecated") return []
      const matrix = json(path.join(r.site, "components", p.replace(/spec\.json$/, "preview.json")))
      return [{ id: spec.id as string, name: spec.title as string, enName: spec.name as string, category: spec.group as string, summary: spec.summary as string, pixso: !!spec.pixso, combos: Object.keys(matrix.combos) }]
    })
  }
  const find = (id: string, key: string) => {
    const c = components(id).find((x) => x.id === key || x.enName.toLowerCase() === key.toLowerCase())
    if (!c) throw new DsError("NOT_FOUND", `没有组件 ${key}；先用 ds_list_components 查看`)
    return c
  }

  const tools: Tool[] = [
    {
      name: "ds_list_systems",
      description: "列出可用的设计系统：id、名称、当前版本。",
      inputSchema: { type: "object", properties: {} },
      run: () => {
        const reg = store.registry()
        return Object.entries(reg.systems).filter(([, e]) => e.status !== "disabled").map(([id, e]) => {
          const rid = store.pointer(id)?.current
          return `${id}　${e.name}　${rid ? `V${store.release(id, rid).version}` : "未发布"}${reg.default === id ? "　（默认）" : ""}`
        }).join("\n") || "没有可用的设计系统"
      },
    },
    {
      name: "ds_get_guide",
      description: "设计手册（风格、颜色角色、字号层级、布局、内容状态、Do/Don't），Token 已替换为当前值。生成或修改界面前先读。section 填章节标题里的词，只返回那一节。",
      inputSchema: { type: "object", properties: { ...SYSTEM, section: S("章节标题关键词，如「颜色」「布局」；不填返回全文") } },
      run: (a) => {
        const r = current(sys(a))
        const md = read(path.join(r.docs, "README.md")) // 12-21 起说明在 docs/，旧版本在 agent/
        if (!a.section) return `（V${r.version}）\n${md}`
        const parts = md.split(/^(?=## )/m).filter((p) => p.startsWith("## ") && p.split("\n")[0].includes(String(a.section)))
        return parts.length ? parts.join("\n") : `手册里没有标题含「${a.section}」的章节。章节：${md.match(/^## .+$/gm)?.map((h) => h.slice(3)).join("、")}`
      },
    },
    {
      name: "ds_search_tokens",
      description: "按名称、用途或值搜索 Token，返回名称、当前值、引用和用途。写样式时用 var(--名称)。",
      inputSchema: { type: "object", properties: { ...SYSTEM, query: S("关键词，如「主色」「斑马纹」「32px」「brand」"), category: S("可选：color / typography / spacing / radius / shadow / other") }, required: ["query"] },
      run: (a) => {
        const r = current(sys(a))
        const view = json(path.join(r.site, "token.json")) as Record<string, { groups?: { label: string; tokens: Json[] }[] }>
        const q = String(a.query).toLowerCase()
        const rows: string[] = []
        for (const [cat, sec] of Object.entries(view)) {
          if (!sec || typeof sec !== "object" || !Array.isArray(sec.groups) || (a.category && a.category !== cat)) continue
          for (const g of sec.groups) for (const t of g.tokens) {
            const value = (t.value ?? (t.fontSize ? `${t.fontSize} / ${t.lineHeight}` : "")) as string
            const hay = `${t.name} ${value} ${t.desc ?? ""} ${g.label}`.toLowerCase()
            if (hay.includes(q)) rows.push(`${t.name} = ${value}${t.ref ? `（引用 ${t.ref}）` : ""}${t.desc ? `　${t.desc}` : ""}　[${g.label}]`)
          }
        }
        return rows.length ? `${rows.slice(0, 40).join("\n")}${rows.length > 40 ? `\n…共 ${rows.length} 个，换更具体的关键词` : ""}` : `没有匹配「${a.query}」的 Token`
      },
    },
    {
      name: "ds_list_components",
      description: "组件目录：id、名称、用途、组合数、是否关联 Pixso。先在这里挑组件，再用 ds_get_component 取片段。",
      inputSchema: { type: "object", properties: { ...SYSTEM, category: S("可选：分类名，如「通用类」") } },
      run: (a) => {
        const list = components(sys(a)).filter((c) => !a.category || c.category === a.category)
        return list.map((c) => `${c.id}　${c.name} ${c.enName}　[${c.category}]　${c.combos.length} 个组合${c.pixso ? "　已关联 Pixso" : ""}\n　${c.summary}`).join("\n")
      },
    },
    {
      name: "ds_get_component",
      description: "组件用法、属性表和代码片段（带关联属性，直接复制使用）。combo 填组合键（如 variant=primary&state=default）取指定组合；不填返回默认组合和常用变体。",
      inputSchema: { type: "object", properties: { ...SYSTEM, id: S("组件 id 或英文名，如 button / Button"), combo: S("可选：组合键") }, required: ["id"] },
      run: (a) => {
        const id = sys(a)
        const c = find(id, String(a.id))
        const r = current(id)
        if (!a.combo) return `${read(path.join(r.agent, "components", c.enName, "README.md"))}\n\n可用组合：${c.combos.join("、")}`
        const html = read(path.join(r.agent, "components", c.enName, "snippets.html"))
        const key = String(a.combo).replace(/&/g, "&amp;")
        const m = new RegExp(`data-combo="${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}">[\\s\\S]*?<!-- 片段开始 -->\\n([\\s\\S]*?)\\n<!-- 片段结束 -->`).exec(html)
        if (!m) return `没有组合 ${a.combo}。可用组合：${c.combos.join("、")}`
        return `${c.name} ${c.enName} · ${a.combo}\n\n${m[1]}`
      },
    },
    {
      name: "ds_list_patterns",
      description: "页面骨架目录（列表页、表单页等）：适用场景和 id。",
      inputSchema: { type: "object", properties: { ...SYSTEM } },
      run: (a) => {
        const r = current(sys(a))
        const p = path.join(r.agent, "patterns/index.md")
        return existsSync(p) ? read(p) : "本设计系统没有页面骨架"
      },
    },
    {
      name: "ds_get_pattern",
      description: "页面骨架的说明和整页 HTML（内容区有开始 / 结束注释，只改中间部分）。",
      inputSchema: { type: "object", properties: { ...SYSTEM, id: S("骨架 id，如 list-page") }, required: ["id"] },
      run: (a) => {
        const r = current(sys(a))
        const dir = path.join(r.agent, "patterns", String(a.id))
        if (!existsSync(dir)) throw new DsError("NOT_FOUND", `没有骨架 ${a.id}；先用 ds_list_patterns 查看`)
        return `${read(path.join(r.docs, "patterns", String(a.id), "README.md"))}\n\n---- template.html ----\n${read(path.join(dir, "template.html"))}`
      },
    },
    {
      name: "ds_install_assets",
      description: "把当前版本的 tokens.css 和组件样式复制到产物目录下的 <id>-assets/（版本相同时跳过）。返回页面 <head> 里要写的两行。",
      inputSchema: { type: "object", properties: { ...SYSTEM, dir: S("产物目录的绝对路径") }, required: ["dir"] },
      run: (a) => {
        const id = sys(a)
        const r = current(id)
        const cssFile = readdirCss(path.join(r.agent, "components"))
        const out = path.join(String(a.dir), `${id}-assets`)
        mkdirSync(out, { recursive: true })
        const first = (p: string) => (existsSync(p) ? read(p).split("\n")[0] : "")
        const fresh = first(path.join(out, "tokens.css")) === first(path.join(r.agent, "tokens/tokens.css"))
        if (!fresh) {
          copyFileSync(path.join(r.agent, "tokens/tokens.css"), path.join(out, "tokens.css"))
          copyFileSync(path.join(r.agent, "components", cssFile), path.join(out, cssFile))
        }
        return `${fresh ? "样式已是" : "已复制"} V${r.version} 到 ${out}\n<link rel="stylesheet" href="${id}-assets/tokens.css">\n<link rel="stylesheet" href="${id}-assets/${cssFile}">`
      },
    },
    {
      name: "ds_check_page",
      description: "自检页面：写死颜色、不存在的 Token 或类名、丢失的 Pixso 关联属性。返回错误和提醒，按报告修到 0 个错误。",
      inputSchema: { type: "object", properties: { ...SYSTEM, path: S("页面 html 的绝对路径") }, required: ["path"] },
      run: (a) => {
        const r = current(sys(a))
        const runner = spawnSync("node", ["--version"]).status === 0 ? "node" : process.execPath
        const res = spawnSync(runner, [path.join(r.agent, "scripts/check.mjs"), String(a.path)], { encoding: "utf8" })
        return (res.stdout || res.stderr).trim()
      },
    },
    // ---------------------------------------------------------------- admin (management sessions)
    {
      name: "ds_get_source",
      admin: true,
      description: "取草稿里的定义（JSON 或 Markdown）和草稿修订号。kind：token（key 为 Token 名）/ component / pattern / guide（key 为 id）。修改前先读。",
      inputSchema: { type: "object", properties: { ...SYSTEM, kind: { type: "string", enum: ["token", "component", "pattern", "guide"] }, key: S("Token 名或 id") }, required: ["kind", "key"] },
      run: async (a) => {
        const id = sys(a)
        if (adminRemote()) {
          const q = new URLSearchParams({ kind: String(a.kind), key: String(a.key) })
          const r = await remoteCall<{ revision: number; file?: string; content: unknown; token?: string }>("GET", `${adminPath(id, "source")}?${q}`)
          return typeof r.content === "string" ? `修订号 ${r.revision}\n\n${r.content}` : JSON.stringify(r, null, 2)
        }
        if (a.kind === "token") {
          const t = store.getSource(id, "tokens")
          const tok = t.content.tokens[String(a.key)]
          if (!tok) throw new DsError("NOT_FOUND", `草稿里没有 Token ${a.key}`)
          return JSON.stringify({ revision: t.revision, token: a.key, content: tok }, null, 2)
        }
        const s = store.getSource(id, a.kind as "component", String(a.key))
        return typeof s.content === "string" ? `修订号 ${s.revision}\n\n${s.content}` : JSON.stringify({ revision: s.revision, file: s.file, content: s.content }, null, 2)
      },
    },
    {
      name: "ds_validate",
      admin: true,
      description: "只校验一个候选定义（不写入）：数据格式、引用、组件范式、模板渲染。返回错误和提醒。",
      inputSchema: { type: "object", properties: { ...SYSTEM, kind: { type: "string", enum: ["token", "component", "pattern", "guide"] }, key: S("Token 名或 id"), content: { description: CONTENT_DOC } }, required: ["kind", "key", "content"] },
      run: async (a) => {
        const id = sys(a)
        const content = contentArg(a)
        if (adminRemote()) return report(await remoteCall("POST", adminPath(id, "validate"), { kind: a.kind, key: String(a.key), content }))
        const c = a.kind === "token" ? tokenCandidate(store, id, String(a.key), content) : { kind: a.kind as "component", key: String(a.key), content }
        return report(store.validate(id, c))
      },
    },
    {
      name: "ds_propose",
      admin: true,
      description: "提交修改：先校验，通过后放进「待确认」，管理员在设计系统页接受后才写入草稿。不通过返回错误码和原因。summary 用一句话说明改了什么。",
      inputSchema: { type: "object", properties: { ...SYSTEM, kind: { type: "string", enum: ["token", "component", "pattern", "guide"] }, key: S("Token 名或 id"), content: { description: `${CONTENT_DOC}；token 填 null 表示删除` }, summary: S("一句话说明") }, required: ["kind", "key", "content", "summary"] },
      run: async (a) => {
        const input = { kind: a.kind as Pending["kind"], key: String(a.key), content: contentArg(a), summary: String(a.summary) }
        const r = adminRemote() ? await remoteCall<Awaited<ReturnType<Store["propose"]>>>("POST", adminPath(sys(a), "propose"), input) : await store.propose(sys(a), input)
        return r.queued ? `已提交，等待管理员在设计系统页确认（编号 ${r.pendingId}）。${r.warnings.length ? `\n提醒：\n${r.warnings.map((w) => `- ${w.code} ${w.message}`).join("\n")}` : ""}` : `没有提交，校验不通过：\n${report(r as never)}`
      },
    },
    {
      name: "ds_link_pixso",
      admin: true,
      description: "把组件关联到 Pixso 设计组件：读取链接指向的 Pixso 组件（用 Octo 已有的 Pixso 授权），生成组件的 design.pixso，并按 ds_propose 提交到「待确认」。url 是 Pixso 里该组件（或组件集）的链接，要带 item-id。",
      inputSchema: { type: "object", properties: { ...SYSTEM, id: S("组件 id"), url: S("Pixso 组件链接，如 https://pixso.cn/app/design/<文件>?item-id=2:820") }, required: ["id", "url"] },
      run: async (a) => {
        const id = sys(a)
        const base = process.env.DS_DSM_URL, token = process.env.DS_DSM_TOKEN
        if (!base || !token) throw new DsError("UNAVAILABLE", "读取 Pixso 需要 Octo 桌面端；请让管理员在设计系统页的「编辑」里关联")
        const res = await fetch(`${base}/api/pixso/resolve`, { method: "POST", headers: { "content-type": "application/json", "x-dsm-token": token }, body: JSON.stringify({ url: a.url }) })
        const body = (await res.json().catch(() => ({}))) as { mapping?: Record<string, unknown>; error?: string }
        if (!res.ok || !body.mapping) throw new DsError("PIXSO", `读取 Pixso 组件失败：${body.error ?? res.status}（未连接 Pixso 时请管理员先在设计系统页连接）`)
        const comp = (adminRemote()
          ? (await remoteCall<{ content: unknown }>("GET", `${adminPath(id, "source")}?${new URLSearchParams({ kind: "component", key: String(a.id) })}`)).content
          : store.getSource(id, "component", String(a.id)).content) as { design?: { pixso?: { identityClass?: string } }; name: string }
        const keep = comp.design?.pixso?.identityClass
        const next = { ...comp, design: { ...(comp.design ?? {}), pixso: { ...body.mapping, ...(keep ? { identityClass: keep } : {}), linkedAt: new Date().toISOString() } } }
        const linkInput = { kind: "component" as const, key: String(a.id), content: next, summary: `关联 Pixso：${comp.name} → ${body.mapping.designName ?? body.mapping.nodeId}` }
        const r = adminRemote() ? await remoteCall<Awaited<ReturnType<Store["propose"]>>>("POST", adminPath(id, "propose"), linkInput) : await store.propose(id, linkInput)
        return r.queued ? `已读取 Pixso 组件「${body.mapping.designName}」（${body.mapping.variantCount ?? "?"} 个变体），关联已提交，等待管理员确认（编号 ${r.pendingId}）` : `没有提交：\n${report(r as never)}`
      },
    },
  ]
  return tools
}

function readdirCss(dir: string) {
  const f = readdirSync(dir).find((x) => x.endsWith(".css"))
  if (!f) throw new DsError("NOT_FOUND", "Agent 包里没有组件样式")
  return f
}
const CONTENT_DOC = "完整的新定义。token / component / pattern 传 JSON 对象（Token 对象、component.json、pattern.json 的内容），guide 传 Markdown 文本"
/** token / component / pattern 的 content 是对象；有的客户端或模型会把它序列化成 JSON 字符串传进来，这里还原。guide 是 Markdown 文本，原样保留。 */
function contentArg(a: Json): unknown {
  const v = a.content
  if (a.kind === "guide" || typeof v !== "string") return v
  const t = v.trim()
  if (t === "null") return null
  if (!/^[[{]/.test(t)) return v
  try { return JSON.parse(t) } catch { throw new DsError("SCHEMA_INVALID", "content 应是 JSON 对象；收到的字符串不是有效 JSON") }
}
function tokenCandidate(store: Store, id: string, key: string, content: unknown) {
  const t = structuredClone(store.getSource(id, "tokens").content)
  if (content === null) delete t.tokens[key]
  else t.tokens[key] = content
  return { kind: "tokens" as const, content: t }
}
function report(r: { ok: boolean; errors: { code: string; file: string; path: string; message: string }[]; warnings: { code: string; message: string }[] }) {
  if (r.ok && !r.warnings.length) return "通过：0 个错误，0 个提醒"
  return [`${r.ok ? "通过" : "不通过"}：${r.errors.length} 个错误，${r.warnings.length} 个提醒`, ...r.errors.map((e) => `✗ ${e.code} ${e.file}${e.path ? ` ${e.path}` : ""}：${e.message}`), ...r.warnings.map((w) => `! ${w.code}：${w.message}`)].join("\n")
}

/** stdio MCP server (newline-delimited JSON-RPC 2.0). */
const readDefault = (storeRoot: string): string | undefined => {
  try { return JSON.parse(readFileSync(path.join(storeRoot, "registry.json"), "utf8")).default ?? undefined } catch { return undefined }
}
export function serveMcp(storeRoot: string, opts: { tools?: "read" | "admin"; by?: string } = {}) {
  const tools = createTools(storeRoot, opts).filter((t) => opts.tools === "admin" || !t.admin)
  const out = (msg: Json) => process.stdout.write(JSON.stringify(msg) + "\n")
  const rl = createInterface({ input: process.stdin })
  rl.on("line", async (line) => {
    if (!line.trim()) return
    let msg: { id?: number | string; method?: string; params?: Json }
    try { msg = JSON.parse(line) } catch { return out({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) }
    const reply = (result: unknown) => msg.id !== undefined && out({ jsonrpc: "2.0", id: msg.id, result })
    switch (msg.method) {
      case "initialize":
        return reply({ protocolVersion: (msg.params?.protocolVersion as string) ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "octo-design-system", version: KIT_VERSION } })
      case "ping":
        return reply({})
      case "tools/list":
        return reply({ tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) })
      case "tools/call": {
        const t = tools.find((x) => x.name === msg.params?.name)
        if (!t) return reply({ isError: true, content: [{ type: "text", text: `没有工具 ${msg.params?.name}` }] })
        const target = (msg.params?.arguments as Json | undefined)?.system
        if (t.admin && !adminRemote() && !canManage(storeRoot, typeof target === "string" && target ? target : (readDefault(storeRoot)))) return reply({ isError: true, content: [{ type: "text", text: "FORBIDDEN：只有设计系统管理员能使用管理工具。请告诉用户需要管理员来做这件事。" }] })
        try {
          return reply({ content: [{ type: "text", text: await t.run((msg.params?.arguments as Json) ?? {}) }] })
        } catch (e) {
          return reply({ isError: true, content: [{ type: "text", text: e instanceof DsError ? `${e.code}：${e.message}` : String((e as Error).message ?? e) }] })
        }
      }
      default:
        if (msg.id !== undefined && !String(msg.method).startsWith("notifications/")) out({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } })
    }
  })
  return new Promise<void>((resolve) => rl.on("close", () => resolve()))
}
