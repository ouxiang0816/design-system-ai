// File primitives for ds-store (spec §9 concurrency rules):
//  - every write goes to a uniquely named temp file (pid + sequence + random) and is renamed into place
//  - read-modify-write of one file inside one process is queued
//  - writing a design system takes <id>/.lock ({ pid, role, at }); a lock older than 60 s, or whose process is gone, is stale
import { randomBytes } from "node:crypto"
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs"
import path from "node:path"

export class DsError extends Error {
  constructor(public code: string, message: string, public status = 400, public detail?: unknown) {
    super(message)
  }
}

let seq = 0
export const tmpName = (p: string) => `${p}.${process.pid}.${++seq}.${randomBytes(4).toString("hex")}.tmp`

export function writeAtomic(p: string, content: string | Buffer) {
  mkdirSync(path.dirname(p), { recursive: true })
  const tmp = tmpName(p)
  writeFileSync(tmp, content)
  renameSync(tmp, p)
}
function writeFileSync(p: string, content: string | Buffer) {
  const fd = openSync(p, "wx")
  try { writeSync(fd, typeof content === "string" ? Buffer.from(content) : content) } finally { closeSync(fd) }
}

export const writeJson = (p: string, data: unknown) => writeAtomic(p, JSON.stringify(data, null, 1) + "\n")
export function readJson<T>(p: string, fallback?: T): T {
  if (!existsSync(p)) {
    if (fallback !== undefined) return fallback
    throw new DsError("NOT_FOUND", `找不到 ${path.basename(p)}`, 404)
  }
  return JSON.parse(readFileSync(p, "utf8")) as T
}

/** In-process queue per key: operations on the same key run one after another. */
const chains = new Map<string, Promise<unknown>>()
export function queued<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
  const prev = chains.get(key) ?? Promise.resolve()
  const next = prev.catch(() => {}).then(fn)
  chains.set(key, next)
  next.finally(() => chains.get(key) === next && chains.delete(key)).catch(() => {})
  return next
}

const STALE_MS = 60_000
const alive = (pid: number) => {
  try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM" }
}

/** Cross-process lock file; waits up to `waitMs`, then fails with LOCKED. */
export async function withLock<T>(lockFile: string, role: string, fn: () => Promise<T> | T, waitMs = 5000): Promise<T> {
  mkdirSync(path.dirname(lockFile), { recursive: true })
  const start = Date.now()
  for (;;) {
    try {
      const fd = openSync(lockFile, "wx")
      writeSync(fd, JSON.stringify({ pid: process.pid, role, at: new Date().toISOString() }))
      closeSync(fd)
      break
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e
      let holder: { pid: number; role: string; at: string } | undefined
      try { holder = JSON.parse(readFileSync(lockFile, "utf8")) } catch { /* being written */ }
      if (holder && (Date.now() - Date.parse(holder.at) > STALE_MS || !alive(holder.pid))) {
        rmSync(lockFile, { force: true })
        continue
      }
      if (Date.now() - start > waitMs)
        throw new DsError("LOCKED", `设计系统正被${holder?.role === "admin" ? "管理后台" : holder?.role === "octo" ? " Octo" : "其他进程"}写入，请稍后再试`, 423, holder)
      await new Promise((r) => setTimeout(r, 25 + Math.random() * 50))
    }
  }
  try {
    return await fn()
  } finally {
    rmSync(lockFile, { force: true })
  }
}
