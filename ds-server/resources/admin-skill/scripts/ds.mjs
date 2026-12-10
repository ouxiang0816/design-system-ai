#!/usr/bin/env node
// 设计系统管理 Skill 的命令行。草稿在本机（和 Octo 设计系统页的表单编辑同一份）：
//   <Octo 配置目录>/workspaces/design-system/<id>/files/   设计系统来源（直接改这里的文件）
//   <Octo 配置目录>/workspaces/design-system/<id>/meta.json 从哪个发布版本开始改的（baseRelease、baseHash）
// Octo 配置目录：OCTO_CONFIG_DIR，否则 $XDG_CONFIG_HOME/octo，否则 ~/.config/octo（与 Octo 桌面端同一规则）。
// 服务地址：OCTO_DS_SERVER_URL，否则本包 config.json 的 server（下载 Skill 包时由后台写入，已含接口前缀 /design-system-server）。
// 身份：Octo 注入命令行的 OCTO_USER_ACCOUNT（当前登录用户的工号）、OCTO_USER_NAME（姓名，可缺省），
// 按统一登录门户方案拼在每个请求的查询串上（account、name）；后台不校验凭证，权限按工号判断。只用 Node 自带模块。
import { createHash } from "node:crypto"
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const cfgFile = join(here, "..", "config.json")
const cfg = existsSync(cfgFile) ? JSON.parse(readFileSync(cfgFile, "utf8")) : {}
const server = String(process.env.OCTO_DS_SERVER_URL || cfg.server || "").replace(/\/+$/, "")
const account = String(process.env.OCTO_USER_ACCOUNT || "").trim()
const userName = String(process.env.OCTO_USER_NAME || "").trim()
/** 地址后面拼上用户字段 account / name */
// 没有工号时不带（后台没开权限校验时照常可用；开了的话会返回 403）
const withUser = (path) => (account ? `${path}${path.includes("?") ? "&" : "?"}${new URLSearchParams({ account, ...(userName ? { name: userName } : {}) })}` : path)
const configDir = process.env.OCTO_CONFIG_DIR || join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "octo")
const wsDir = (id) => join(configDir, "workspaces", "design-system", id)
const filesDir = (id) => join(wsDir(id), "files")
const metaFile = (id) => join(wsDir(id), "meta.json")

const USAGE = `用法（<id> 是设计系统 id，如 gts）：
  node ds.mjs systems                       列出设计系统（id、名称、当前发布版本、我能否管理）
  node ds.mjs pull <id>                     准备本机草稿：没有就从当前发布版本拉一份；已有就保留（打印目录和状态）
  node ds.mjs status <id>                   本机草稿状态：目录、从哪个版本开始改、改了哪些文件、是否有人发布了更新的版本
  node ds.mjs check <id>                    把本机草稿交给后台校验并刷新设计系统页的预览（不发布）
  node ds.mjs publish <id> <一句话说明>       发布本机草稿（管理员明确要求发布时才用），成功后本机草稿清空
  node ds.mjs discard <id>                  放弃本机草稿（管理员明确要求时才用）
  node ds.mjs files <id> [前缀]              当前发布版本里的文件（Agent 包在 agent/ 下）
  node ds.mjs cat <id> <路径>                读当前发布版本里的一个文件，如 agent/README.md
  node ds.mjs tokens <id> <关键词…>          在当前发布版本的 Token 表里按关键词找`

function fail(msg, code = 1) {
  process.stderr.write(msg + "\n")
  process.exit(code)
}
const out = (v) => process.stdout.write((typeof v === "string" ? v : JSON.stringify(v, null, 2)) + "\n")

async function call(path, init = {}) {
  if (!server) fail("不知道设计系统后台地址：本包缺 config.json，也没有设置 OCTO_DS_SERVER_URL。请重新安装管理 Skill 或联系平台管理员。")
  let res
  try {
    res = await fetch(server + withUser(path), {
      ...init,
      headers: { ...(init.body ? { "content-type": "application/json" } : {}) },
    })
  } catch (e) {
    fail(`连不上设计系统后台 ${server}：${e.message}`)
  }
  const type = res.headers.get("content-type") || ""
  const data = type.includes("json") ? await res.json().catch(() => ({})) : await res.text()
  if (!res.ok) {
    const msg = typeof data === "object" ? data.error || JSON.stringify(data) : data
    if (res.status === 403) fail(`没有权限（403）：${msg}${account ? "" : "（没拿到当前登录用户的工号 OCTO_USER_ACCOUNT，请在 Octo 里重新登录后再试）"}`)
    fail(`后台返回 ${res.status}：${msg}`)
  }
  return data
}

// ---------------------------------------------------------------- 本机草稿读写（和 Octo 桌面端 workspaces 同一格式、同一摘要算法）
function readTree(dir) {
  const files = {}
  const walk = (rel) => {
    for (const name of readdirSync(join(dir, rel))) {
      const r = rel ? `${rel}/${name}` : name
      const st = lstatSync(join(dir, r))
      if (st.isDirectory()) walk(r)
      else if (st.isFile()) files[r] = readFileSync(join(dir, r))
    }
  }
  if (existsSync(dir)) walk("")
  return files
}
function hashOf(files) {
  const h = createHash("sha256")
  for (const p of Object.keys(files).sort()) h.update(p).update("\0").update(createHash("sha256").update(files[p]).digest("hex")).update("\n")
  return h.digest("hex")
}
function writeTree(dir, files) {
  const tmp = `${dir}.writing-${process.pid}`
  rmSync(tmp, { recursive: true, force: true })
  for (const [p, buf] of Object.entries(files)) {
    const abs = resolve(tmp, p)
    if (!abs.startsWith(resolve(tmp) + sep)) fail(`文件路径不合法：${p}`)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, buf)
  }
  rmSync(dir, { recursive: true, force: true })
  renameSync(tmp, dir)
}
const readMeta = (id) => (existsSync(metaFile(id)) ? JSON.parse(readFileSync(metaFile(id), "utf8")) : null)
const has = (id) => existsSync(join(filesDir(id), "system.json")) && !!readMeta(id)
const b64 = (files) => Object.fromEntries(Object.entries(files).map(([p, b]) => [p, Buffer.from(b).toString("base64")]))
const unb64 = (files) => Object.fromEntries(Object.entries(files).map(([p, s]) => [p, Buffer.from(s, "base64")]))

async function currentRelease(id) {
  const m = await call("/api/mirror")
  return (m.systems || []).find((x) => x.id === id)?.current ?? null
}
async function needCurrent(id) {
  const cur = await currentRelease(id)
  if (!cur) fail(`没有已发布的设计系统 ${id}。用 node ds.mjs systems 看有哪些。`)
  return cur
}
async function pull(id) {
  const b = await call(`/api/ws/${encodeURIComponent(id)}/local-draft/base`)
  const files = unb64(b.files)
  mkdirSync(wsDir(id), { recursive: true })
  writeTree(filesDir(id), files)
  const baseHash = hashOf(files)
  writeFileSync(metaFile(id), JSON.stringify({ baseRelease: b.baseRelease, baseHash, pulledAt: new Date().toISOString() }, null, 2) + "\n")
  return { baseRelease: b.baseRelease, baseHash }
}
async function status(id) {
  if (!has(id)) return { id, localDraft: false, dir: filesDir(id) }
  const meta = readMeta(id)
  const files = readTree(filesDir(id))
  const cur = await currentRelease(id)
  return {
    id,
    localDraft: true,
    dir: filesDir(id),
    baseRelease: meta.baseRelease,
    modified: hashOf(files) !== meta.baseHash,
    currentRelease: cur,
    newerReleaseExists: !!cur && cur !== meta.baseRelease,
  }
}

const [cmd, id, a, ...rest] = process.argv.slice(2)
const needId = () => { if (!id || !/^[a-z][a-z0-9-]*$/.test(id)) fail(USAGE) }
switch (cmd) {
  case "systems": {
    const [list, mirror] = await Promise.all([call("/api/list"), call("/api/mirror")])
    const cur = Object.fromEntries((mirror.systems || []).map((s) => [s.id, s]))
    out((list.systems || []).map((s) => ({ id: s.id, name: s.name, version: s.version ?? null, release: cur[s.id]?.current ?? null, canManage: !!s.canManage, localDraft: has(s.id) })))
    break
  }
  case "pull": {
    needId()
    if (!has(id)) await pull(id)
    out(await status(id))
    break
  }
  case "status": {
    needId()
    out(await status(id))
    break
  }
  case "check": {
    needId()
    if (!has(id)) fail(`本机还没有 ${id} 的草稿，先运行 pull。`)
    const meta = readMeta(id)
    const r = await call(`/api/ws/${encodeURIComponent(id)}/local-draft`, { method: "PUT", body: JSON.stringify({ files: b64(readTree(filesDir(id))), baseRelease: meta.baseRelease }) })
    out({ ok: r.ok, errors: r.errors, warnings: (r.warnings || []).slice(0, 20), warningCount: (r.warnings || []).length })
    if (!r.ok) process.exit(2)
    break
  }
  case "publish": {
    needId()
    const note = [a, ...rest].join(" ").trim()
    if (!note) fail("publish 需要一句话说明这次发布改了什么。")
    if (!has(id)) fail(`本机没有 ${id} 的草稿，没有可发布的内容。`)
    const meta = readMeta(id)
    const r = await call(`/api/ws/${encodeURIComponent(id)}/local-draft/publish`, { method: "POST", body: JSON.stringify({ files: b64(readTree(filesDir(id))), baseRelease: meta.baseRelease, note }) })
    rmSync(wsDir(id), { recursive: true, force: true })
    out({ published: true, steps: r.steps, changedFiles: r.changedFiles })
    break
  }
  case "discard": {
    needId()
    rmSync(wsDir(id), { recursive: true, force: true })
    await call(`/api/ws/${encodeURIComponent(id)}/local-draft`, { method: "DELETE" }).catch(() => {})
    out({ discarded: true })
    break
  }
  case "files": {
    needId()
    const rid = await needCurrent(id)
    const m = await call(`/api/ws/${encodeURIComponent(id)}/releases/${rid}/manifest`)
    out(m.files.filter((f) => !a || f.path.startsWith(a)).map((f) => f.path).join("\n"))
    break
  }
  case "cat": {
    needId()
    if (!a) fail(USAGE)
    const rid = await needCurrent(id)
    out(await call(`/api/ws/${encodeURIComponent(id)}/releases/${rid}/file?path=${encodeURIComponent(a)}`))
    break
  }
  case "tokens": {
    needId()
    if (!a) fail(USAGE)
    const rid = await needCurrent(id)
    const md = String(await call(`/api/ws/${encodeURIComponent(id)}/releases/${rid}/file?path=${encodeURIComponent("agent/tokens/tokens.md")}`))
    const words = [a, ...rest].map((w) => w.toLowerCase())
    const hits = md.split("\n").filter((l) => words.every((w) => l.toLowerCase().includes(w)))
    out(hits.length ? hits.join("\n") : `没有找到包含「${words.join(" ")}」的 Token。换个关键词，或 cat ${id} agent/tokens/tokens.md 看全表。`)
    break
  }
  default:
    fail(USAGE, cmd ? 1 : 0)
}
