#!/usr/bin/env node
// 设计系统管理 Skill 的命令行。草稿在编辑会话的工作目录里（编辑数据包，和会话右侧编辑页的可视化编辑同一份，12-11 起）：
//   <会话工作目录>/ds-draft-<id>/files/      设计系统来源（直接改这里的文件）
//   <会话工作目录>/ds-draft-<id>/meta.json   从哪个发布版本开始改的（baseRelease、baseHash）
//   <会话工作目录>/ds-draft-<id>/edit.html、preview.html、engine/   编辑页、预览页、本机编辑引擎（预览在本机生成，编辑期间不连后台）
// 会话工作目录：DS_DRAFT_ROOT，否则当前目录（Agent 的命令行就在会话工作目录里运行）。
// 发布只能在会话右侧的编辑页点「发布」，这里没有发布命令。
// 服务地址：OCTO_DS_SERVER_URL，否则本包 config.json 的 server（成品包里写死，已含接口前缀 /design-system-server）。
// 不带用户身份：请求里不放工号和姓名，后台按不校验权限的方式处理（后台日志里操作人记为匿名）。只用 Node 自带模块。
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const cfgFile = join(here, "..", "config.json")
const cfg = existsSync(cfgFile) ? JSON.parse(readFileSync(cfgFile, "utf8")) : {}
const server = String(process.env.OCTO_DS_SERVER_URL || cfg.server || "").replace(/\/+$/, "")
const draftRoot = resolve(process.env.DS_DRAFT_ROOT || process.cwd())
const wsDir = (id) => join(draftRoot, `ds-draft-${id}`)
const filesDir = (id) => join(wsDir(id), "files")
const metaFile = (id) => join(wsDir(id), "meta.json")

const USAGE = `用法（<id> 是设计系统 id，如 gts）：
  node ds.mjs systems                       列出设计系统（id、名称、当前发布版本、我能否管理）
  node ds.mjs pull <id>                     准备草稿（会话工作目录下的 ds-draft-<id>/）：没有就从当前发布版本拉一份；已有就保留
  node ds.mjs status <id>                   草稿状态：目录、从哪个版本开始改、有没有改动、是否有人发布了更新的版本
  node ds.mjs check <id>                    在本机校验草稿并生成预览（不连后台、不发布；右侧编辑页几秒内自动刷新）
  node ds.mjs discard <id>                  放弃草稿（管理员明确要求时才用）
  node ds.mjs files <id> [前缀]              当前发布版本里的文件（Agent 包在 agent/ 下）
  node ds.mjs cat <id> <路径>                读当前发布版本里的一个文件，如 agent/SKILL.md
  node ds.mjs tokens <id> <关键词…>          在当前发布版本的 Token 表里按关键词找`

function fail(msg, code = 1) {
  process.stderr.write(msg + "\n")
  process.exit(code)
}
const out = (v) => process.stdout.write((typeof v === "string" ? v : JSON.stringify(v, null, 2)) + "\n")

async function call(path, init = {}) {
  if (!server) fail("不知道设计系统后台地址：本包缺 config.json，也没有设置 OCTO_DS_SERVER_URL。请重新安装「设计系统管理」Skill 或联系平台管理员。")
  let res
  try {
    res = await fetch(server + path, {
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
// 草稿齐全：files/ 有 system.json，meta.json 带 baseHash（缺任何一样都按没有草稿处理，重新下载）
const has = (id) => existsSync(join(filesDir(id), "system.json")) && typeof readMeta(id)?.baseHash === "string"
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
  // 编辑数据包：来源 + 编辑页 / 预览页 + 本机编辑引擎（和点「编辑」时 Octo 下载的是同一个包）
  const p = await call(`/api/ws/${encodeURIComponent(id)}/edit-package`)
  const dir = wsDir(id)
  mkdirSync(dir, { recursive: true })
  writeTree(filesDir(id), unb64(p.files))
  for (const [rel, buf] of Object.entries(unb64(p.assets || {}))) {
    const abs = resolve(dir, rel)
    if (!abs.startsWith(resolve(dir) + sep) || rel === "meta.json" || rel.startsWith("files/")) fail(`数据包里的文件路径不合法：${rel}`)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, buf)
  }
  writeFileSync(metaFile(id), JSON.stringify(p.meta, null, 2) + "\n")
  return p.meta
}
// 已有草稿：站点外壳（编辑页、本机引擎）旧了就只换外壳，files/ 和 meta 里的起点不动
async function refreshShell(id) {
  const p = await call(`/api/ws/${encodeURIComponent(id)}/edit-package`)
  const meta = readMeta(id)
  if (!p.meta?.shell || meta.shell === p.meta.shell) return
  const dir = wsDir(id)
  for (const [rel, buf] of Object.entries(unb64(p.assets || {}))) {
    const abs = resolve(dir, rel)
    if (!abs.startsWith(resolve(dir) + sep) || rel === "meta.json" || rel.startsWith("files/")) fail(`数据包里的文件路径不合法：${rel}`)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, buf)
  }
  writeFileSync(metaFile(id), JSON.stringify({ ...meta, shell: p.meta.shell }, null, 2) + "\n")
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
    if (!has(id)) {
      // files/ 里已经有东西但 meta.json 坏了：可能是管理员没发布的修改，不覆盖，让管理员决定
      if (Object.keys(readTree(filesDir(id))).length) fail(`草稿目录 ${wsDir(id)} 里有文件，但 meta.json 缺失或没有 baseHash，没法判断是从哪个版本改的。要放弃这些修改请先 discard 再 pull。`)
      await pull(id)
    } else await refreshShell(id)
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
    if (!has(id)) fail(`会话目录里还没有 ${id} 的草稿，先运行 pull。`)
    const engine = join(wsDir(id), "engine", "ds-local.mjs")
    if (!existsSync(engine)) fail(`草稿目录里缺少本机编辑引擎（${engine}），请先 discard 再 pull。`)
    // 本机校验 + 生成预览（右侧编辑页按修订号自动刷新）
    const r = spawnSync(process.execPath, [engine, "check", "--dir", wsDir(id)], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    if (r.stdout) process.stdout.write(r.stdout)
    // 12-21：顺带看一眼后台有没有更新的发布（会话可能是几天前开的，草稿基于旧版本）。连不上后台不影响校验结果
    const meta = readMeta(id)
    const cur = server ? await fetch(`${server}/api/mirror`, { signal: AbortSignal.timeout(5000) }).then((x) => x.json()).then((m) => (m.systems || []).find((x) => x.id === id)?.current ?? null).catch(() => null) : null
    if (cur && cur !== meta.baseRelease)
      process.stdout.write(`\n注意：后台已有更新的发布版本 ${cur}，这份草稿是基于 ${meta.baseRelease || "未发布的导入"} 改的。在编辑页发布会覆盖 ${cur} 的内容。把这件事告诉管理员，问是继续用这份草稿，还是 discard 后重新 pull 最新版本再改。\n`)
    if (r.status !== 0) { if (r.stderr) process.stderr.write(r.stderr); process.exit(r.status || 2) }
    break
  }
  case "publish": {
    fail("发布只能由管理员在会话右侧的编辑页点「发布」，命令行不能发布。请告诉管理员去编辑页发布。")
    break
  }
  case "discard": {
    needId()
    rmSync(wsDir(id), { recursive: true, force: true })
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
    // 12-21：新版 Agent 包去掉了 tokens.md（给人看的表），Token 名和值都在 tokens.css 里；老版本的发布仍有 tokens.md，有就用它
    const have = new Set((await call(`/api/ws/${encodeURIComponent(id)}/releases/${rid}/manifest`)).files.map((f) => f.path))
    const table = ["agent/tokens/tokens.md", "agent/tokens/tokens.css"].find((p) => have.has(p))
    if (!table) fail(`当前发布版本里没有 Token 表（agent/tokens/tokens.md 或 tokens.css）。`)
    const text = String(await call(`/api/ws/${encodeURIComponent(id)}/releases/${rid}/file?path=${encodeURIComponent(table)}`))
    const words = [a, ...rest].map((w) => w.toLowerCase())
    const lines = table.endsWith(".css") ? text.split("\n").filter((l) => /^\s*--/.test(l)).map((l) => l.trim()) : text.split("\n")
    const hits = lines.filter((l) => words.every((w) => l.toLowerCase().includes(w)))
    out(hits.length ? hits.join("\n") : `没有找到包含「${words.join(" ")}」的 Token。换个关键词，或 cat ${id} ${table} 看全表。`)
    break
  }
  default:
    fail(USAGE, cmd ? 1 : 0)
}
