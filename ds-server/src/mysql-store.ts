// 设计系统仓库接 MySQL（内网部署）。
//
// 分工：
//   · MySQL 是"可编辑数据"的准据：登记表 registry.json、会话绑定 bindings.json，每个设计系统的 draft.json、pointer.json、
//     封面 cover.*、来源 source/**。另有操作记录表 ds_audit（谁、什么时候、改了哪个设计系统的哪些文件）。
//   · 本地磁盘（挂载目录）放发布产物 releases/、导入暂存 imports/、草稿预览 preview/ 等，发布后不再改动或可以重建。
//   · 工具包照旧读写磁盘上的 ds-store；这里在每次写操作外面套一层事务（工具包的 setStoreTransaction）：
//     拿数据库锁 → 执行写操作 → 把磁盘上变了的可编辑文件写进 MySQL（同一个数据库事务，附一条操作记录）。
//     写数据库失败时，把磁盘上的可编辑文件恢复成数据库里的样子，删掉这次新建的发布目录，并返回 503。
//   · 启动时：数据库是空的 → 把磁盘上已有的数据导入；数据库有数据 → 以数据库为准覆盖磁盘（写回不同的、删掉多出来的）。
//
// 多个后台进程共用一个库和一个数据目录（例如多实例部署的 ds-server；12-09 前还有单独的管理台后端 ds-admin-server）：
//   · 所有写操作都在同一把数据库锁里排队，同一时间只有一个进程在写；
//   · 每次提交都把 ds_meta 里的「数据版本」(gen) 换成新值；拿到锁后发现版本不是自己上次看到的，说明别的进程写过，
//     先按数据库更新自己记的「已写过的文件」（磁盘和数据库不一致时以数据库为准写回），再执行写操作——
//     这样只会把自己这次真正改的文件写进数据库，操作记录不会记到别人头上；
//   · 启动对齐也在锁里做，不会和正在运行的另一个进程撞上。
// 两个进程必须挂同一个数据目录（发布产物只在磁盘上）。同一个数据目录也不能同时被两个以上的 ds-server 使用。
import { createHash, randomBytes } from "node:crypto"
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, sep } from "node:path"
import mysql from "mysql2/promise"
import { mysqlPeople, type PeopleStore } from "./people"
import { mysqlOpLog, type OpLog } from "./oplog"
import { mysqlUsers, type UserNames } from "./users"
export type Logger = { log: (...a: unknown[]) => void; warn: (...a: unknown[]) => void; error: (...a: unknown[]) => void }

export type MysqlConfig = {
  host: string
  port?: number
  user: string
  password?: string
  database: string
  /** 连接池大小，默认 5 */
  connectionLimit?: number
  /**
   * 连接加密。MySQL 8.0 默认的密码方式（caching_sha2_password）要求加密连接或服务器公钥：
   *   "on"（默认）加密但不校验证书——MySQL 8.0 自带自签名证书，开箱可用；
   *   "verify" 加密并用 sslCa 校验证书；
   *   "off" 不加密——此时账号需用 mysql_native_password，或设置 allowPublicKeyRetrieval / serverPublicKeyFile。
   */
  ssl?: "on" | "verify" | "off"
  /** ssl 为 verify 时的 CA 证书文件 */
  sslCa?: string
  /** 服务器 RSA 公钥文件（ssl 为 off 且账号用 caching_sha2_password 时） */
  serverPublicKeyFile?: string
  /** 允许从服务器取公钥（不加密时有被中间人截获密码的风险，只在可信网络里用） */
  allowPublicKeyRetrieval?: boolean
}
type TxnContext = { root: string; by: string; role: string; system?: string }
type TxnRunner = <T>(ctx: TxnContext, fn: () => Promise<T>) => Promise<T>
export type TxnKit = {
  setStoreTransaction?: (root: string, runner: TxnRunner | undefined) => void
  DsError?: new (code: string, message: string, status?: number) => Error
}

/** 数据库不可用 / 写失败：503。用工具包自己的错误类型，工具包的接口才会按 503 返回。 */
let makeError = (message: string): Error => Object.assign(new Error(message), { status: 503, code: "DB_WRITE_FAILED" })

const SYSTEM_ID = /^[a-z][a-z0-9-]*$/
const ROOT_FILES = ["registry.json", "bindings.json"]
const SKIP_IN_SYSTEM = new Set(["releases", "imports", "preview"])
const LOCK_NAME = "octo-ds-store"
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex")
const toKey = (rel: string) => rel.split(sep).join("/")

type Stat = { size: number; mtimeMs: number; ino: number }
const statOf = (f: string): Stat => { const s = lstatSync(f); return { size: s.size, mtimeMs: s.mtimeMs, ino: s.ino } }
const sameStat = (a: Stat, b: Stat) => a.size === b.size && a.mtimeMs === b.mtimeMs && a.ino === b.ino
const hidden = (name: string) => name.startsWith(".") || name.endsWith(".tmp")

/** 磁盘上所有可编辑文件（相对 ds-store 的路径，用 / 分隔）。 */
export function listMutable(root: string): string[] {
  const out: string[] = []
  if (!existsSync(root)) return out
  for (const f of ROOT_FILES) if (existsSync(join(root, f)) && lstatSync(join(root, f)).isFile()) out.push(f)
  for (const id of readdirSync(root)) {
    if (!SYSTEM_ID.test(id)) continue
    const dir = join(root, id)
    if (!lstatSync(dir).isDirectory()) continue
    for (const name of readdirSync(dir)) {
      if (hidden(name) || SKIP_IN_SYSTEM.has(name)) continue
      const p = join(dir, name)
      const st = lstatSync(p)
      if (st.isFile()) out.push(`${id}/${name}`)
      else if (st.isDirectory() && name === "source") walk(p, `${id}/source`, out)
    }
  }
  return out.sort()
}
function walk(dir: string, rel: string, out: string[]) {
  for (const name of readdirSync(dir)) {
    if (hidden(name)) continue
    const p = join(dir, name)
    const st = lstatSync(p)
    if (st.isDirectory()) walk(p, `${rel}/${name}`, out)
    else if (st.isFile()) out.push(`${rel}/${name}`)
  }
}
function releaseDirs(root: string) {
  const out = new Set<string>()
  if (!existsSync(root)) return out
  for (const id of readdirSync(root)) {
    const d = join(root, id, "releases")
    if (!SYSTEM_ID.test(id) || !existsSync(d)) continue
    for (const r of readdirSync(d)) out.add(`${id}/releases/${r}`)
  }
  return out
}
function writeFileAtomic(file: string, bytes: Buffer) {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`
  writeFileSync(tmp, bytes)
  renameSync(tmp, file)
}
/** 删文件后，顺手删掉 source/ 里因此变空的目录。 */
function removeFile(root: string, rel: string) {
  rmSync(join(root, rel), { force: true })
  let d = dirname(join(root, rel))
  while (d.startsWith(root + sep) && d.includes(`${sep}source`)) {
    try { if (readdirSync(d).length) break; rmSync(d, { recursive: true }) } catch { break }
    d = dirname(d)
  }
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ds_doc (
    path VARCHAR(512) NOT NULL,
    content LONGBLOB NOT NULL,
    sha256 CHAR(64) NOT NULL,
    size INT UNSIGNED NOT NULL,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_by VARCHAR(64) NOT NULL DEFAULT '',
    PRIMARY KEY (path)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  `CREATE TABLE IF NOT EXISTS ds_audit (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    actor VARCHAR(64) NOT NULL,
    role VARCHAR(16) NOT NULL,
    system_id VARCHAR(64) NULL,
    changed INT UNSIGNED NOT NULL,
    removed INT UNSIGNED NOT NULL,
    paths MEDIUMTEXT NOT NULL,
    PRIMARY KEY (id),
    KEY idx_system_at (system_id, at),
    KEY idx_actor_at (actor, at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  // 预览打点：每次有人打开设计系统网站记一行（谁、哪个设计系统、什么时候）；预览数 = 行数
  `CREATE TABLE IF NOT EXISTS ds_view (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    system_id VARCHAR(64) NOT NULL,
    employee_id VARCHAR(64) NOT NULL,
    at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_system_at (system_id, at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  // 人员名单：管理台「人员管理」维护（姓名 + 工号），指定管理员时从这里选；见 people.ts
  `CREATE TABLE IF NOT EXISTS ds_person (
    employee_id VARCHAR(64) NOT NULL,
    name VARCHAR(64) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    created_by VARCHAR(64) NOT NULL DEFAULT '',
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (employee_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  // 操作记录：管理台「操作记录」页（谁、什么时候、什么操作、哪个设计系统、改了什么）；见 oplog.ts
  `CREATE TABLE IF NOT EXISTS ds_oplog (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    at DATETIME(3) NOT NULL,
    actor VARCHAR(64) NOT NULL,
    type VARCHAR(32) NOT NULL,
    system_id VARCHAR(64) NULL,
    system_name VARCHAR(128) NULL,
    summary VARCHAR(500) NOT NULL,
    details MEDIUMTEXT NOT NULL,
    PRIMARY KEY (id),
    KEY idx_system (system_id, id),
    KEY idx_actor (actor, id),
    KEY idx_type (type, id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  // 名字缓存：工号 → 姓名，请求带来的 name 有变化时顺手写入（统一登录门户方案）；见 users.ts。avatar 预留，头像按工号派生
  `CREATE TABLE IF NOT EXISTS ds_user (
    employee_id VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    avatar VARCHAR(1024) NULL,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (employee_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS ds_meta (
    k VARCHAR(64) NOT NULL,
    v VARCHAR(255) NOT NULL,
    PRIMARY KEY (k)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
]

export type MysqlStore = {
  /** 最近一次连接数据库是否正常（健康检查用） */
  ping(): Promise<boolean>
  /** 预览打点：记一次「某人打开了某设计系统的网站」，返回这个设计系统的预览总数 */
  recordView(systemId: string, employeeId: string): Promise<number>
  /** 各设计系统的预览总数 */
  viewCounts(): Promise<Record<string, number>>
  /** 人员名单（ds_person 表）的读写 */
  people: PeopleStore
  /** 操作记录（ds_oplog 表） */
  oplog: OpLog
  /** 名字缓存（ds_user 表） */
  users: UserNames
  close(): Promise<void>
}

/**
 * 连接 MySQL、建表、把磁盘和数据库对齐，然后给工具包注册事务。
 * 必须在处理任何请求之前调用。
 */
export async function attachMysql(storeRoot: string, cfg: MysqlConfig, kit: TxnKit, log: Logger): Promise<MysqlStore> {
  if (typeof kit.setStoreTransaction !== "function") throw new Error("工具包版本过旧：缺少 setStoreTransaction，请用 v2 迁移包里的 ds-kit")
  const KitError = kit.DsError
  if (KitError) makeError = (message) => new KitError("DB_WRITE_FAILED", message, 503)
  const pool = mysql.createPool({
    host: cfg.host, port: cfg.port ?? 3306, user: cfg.user, password: cfg.password, database: cfg.database,
    connectionLimit: cfg.connectionLimit ?? 5, charset: "utf8mb4", supportBigNumbers: true, connectTimeout: 10_000,
    ...connectionSecurity(cfg),
  })
  try {
    for (const sql of SCHEMA) await pool.query(sql)
  } catch (e) {
    await pool.end().catch(() => {})
    throw new Error(`连接 MySQL 失败（${cfg.user}@${cfg.host}:${cfg.port ?? 3306}/${cfg.database}）：${(e as Error).message}`)
  }
  mkdirSync(storeRoot, { recursive: true })

  /** 已写进数据库的文件：路径 → 磁盘上的 stat 和内容哈希（用于快速找出变化） */
  const index = new Map<string, Stat & { sha: string }>()
  const remember = (rel: string, hash: string) => index.set(rel, { ...statOf(join(storeRoot, rel)), sha: hash })
  /** 数据版本：每次提交换成新值（本进程标识 + 序号）；拿到锁后和它比，就知道别的进程有没有写过 */
  const instance = randomBytes(6).toString("hex")
  let seq = 0
  let seenGen: string | null = null
  const readGen = async (conn: mysql.PoolConnection) => {
    const [rows] = (await conn.query("SELECT v FROM ds_meta WHERE k = 'gen'")) as unknown as [Array<{ v: string }>]
    return rows[0]?.v ?? null
  }
  const bumpGen = async (conn: mysql.PoolConnection) => {
    const gen = `${instance}-${++seq}`
    await conn.query("REPLACE INTO ds_meta (k, v) VALUES ('gen', ?)", [gen])
    return gen
  }
  const lock = async (conn: mysql.PoolConnection, wait: number) => {
    const [[got]] = (await conn.query("SELECT GET_LOCK(?, ?) AS ok", [LOCK_NAME, wait])) as unknown as [[{ ok: number | null }]]
    if (got.ok !== 1) throw makeError("数据库锁等待超时，请稍后再试")
  }
  const unlock = (conn: mysql.PoolConnection) => conn.query("SELECT RELEASE_LOCK(?)", [LOCK_NAME]).catch(() => {})

  /**
   * 按数据库对齐：磁盘上内容不同的写回、数据库里没有的删掉，并更新「已写过的文件」记录。
   * 启动时对所有文件做；运行中别的进程写过之后，只看数据库里哈希和自己记录不同的文件（共用数据目录时通常只是更新记录）。
   */
  async function catchUp(conn: mysql.PoolConnection, full: boolean) {
    const [rows] = (await conn.query("SELECT path, sha256 FROM ds_doc")) as unknown as [Array<{ path: string; sha256: string }>]
    const want = new Map(rows.map((r) => [r.path, r.sha256]))
    const changedSystems = new Set<string>()
    let wrote = 0, removed = 0
    for (const [rel, hash] of want) {
      if (!full && index.get(rel)?.sha === hash) continue
      const f = join(storeRoot, rel)
      if (!(existsSync(f) && sha(readFileSync(f)) === hash)) {
        const [[row]] = (await conn.query("SELECT content FROM ds_doc WHERE path = ?", [rel])) as unknown as [[{ content: Buffer }]]
        writeFileAtomic(f, row.content)
        wrote++
        if (rel.includes("/source/")) changedSystems.add(rel.split("/")[0])
      }
      remember(rel, hash)
    }
    for (const rel of full ? listMutable(storeRoot) : [...index.keys()]) {
      if (want.has(rel)) continue
      index.delete(rel)
      if (!existsSync(join(storeRoot, rel))) continue
      removeFile(storeRoot, rel)
      removed++
      if (rel.includes("/source/")) changedSystems.add(rel.split("/")[0])
    }
    // 来源变了，草稿预览作废（打开时会重建）
    for (const id of changedSystems) rmSync(join(storeRoot, id, "preview"), { recursive: true, force: true })
    return { total: want.size, wrote, removed }
  }

  // ---------------------------------------------------------------- 启动对齐（在锁里做：另一个后台进程可能正在运行）
  {
    const conn = await pool.getConnection()
    try {
      await lock(conn, 120)
      const [[{ n }]] = (await conn.query("SELECT COUNT(*) AS n FROM ds_doc")) as unknown as [[{ n: number }]]
      if (Number(n) === 0) {
        const files = listMutable(storeRoot)
        try {
          await conn.beginTransaction()
          for (const rel of files) {
            const bytes = readFileSync(join(storeRoot, rel))
            await conn.query("INSERT INTO ds_doc (path, content, sha256, size, updated_by) VALUES (?, ?, ?, ?, ?)", [rel, bytes, sha(bytes), bytes.length, "import"])
          }
          await conn.query("INSERT INTO ds_audit (actor, role, system_id, changed, removed, paths) VALUES ('system', 'import', NULL, ?, 0, ?)", [files.length, JSON.stringify(files.slice(0, 2000))])
          await conn.query("REPLACE INTO ds_meta (k, v) VALUES ('schema', '1'), ('imported_at', ?)", [new Date().toISOString()])
          const gen = await bumpGen(conn)
          await conn.commit()
          seenGen = gen
        } catch (e) {
          await conn.rollback().catch(() => {})
          throw e
        }
        for (const rel of files) remember(rel, sha(readFileSync(join(storeRoot, rel))))
        log.log(`[mysql] MySQL 是空的：已导入磁盘上的 ${files.length} 个文件`)
      } else {
        seenGen = await readGen(conn)
        const r = await catchUp(conn, true)
        log.log(`[mysql] 已按 MySQL 对齐磁盘：共 ${r.total} 个文件，写回 ${r.wrote} 个，删除 ${r.removed} 个`)
      }
    } finally {
      await unlock(conn)
      conn.release()
    }
  }
  checkReleases(storeRoot, log)

  // ---------------------------------------------------------------- 写操作事务
  let chain: Promise<unknown> = Promise.resolve()
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn)
    chain = run.catch(() => {})
    return run
  }

  const runner: TxnRunner = (ctx, fn) => serial(async () => {
    const conn = await pool.getConnection().catch((e) => { throw makeError(`数据库不可用，未执行写操作：${(e as Error).message}`) })
    try {
      await lock(conn, 30)
      // 别的后台进程写过：先按数据库更新记录，下面只会把这次真正改的文件写进数据库
      const gen = await readGen(conn)
      if (gen !== seenGen) {
        const r = await catchUp(conn, false)
        if (r.wrote || r.removed) log.warn(`[mysql] 磁盘和数据库不一致，已按数据库写回 ${r.wrote} 个、删除 ${r.removed} 个文件（两个后台要挂同一个数据目录）`)
        seenGen = gen
      }
      const before = releaseDirs(storeRoot)
      let result: Awaited<ReturnType<typeof fn>> | undefined, failure: unknown, failed = false
      try { result = await fn() } catch (e) { failure = e; failed = true }

      // 不管写操作成功与否，都把磁盘上的实际变化同步进数据库（和单机版"磁盘上是什么就是什么"保持一致）
      const changed: Array<{ rel: string; bytes: Buffer; hash: string }> = []
      const now = new Set(listMutable(storeRoot))
      for (const rel of now) {
        const st = statOf(join(storeRoot, rel))
        const known = index.get(rel)
        if (known && sameStat(known, st)) continue
        const bytes = readFileSync(join(storeRoot, rel))
        const hash = sha(bytes)
        if (known && known.sha === hash) { index.set(rel, { ...st, sha: hash }); continue }
        changed.push({ rel, bytes, hash })
      }
      const removedPaths = [...index.keys()].filter((rel) => !now.has(rel))
      if (changed.length || removedPaths.length) {
        try {
          await conn.beginTransaction()
          for (const c of changed)
            await conn.query(
              "INSERT INTO ds_doc (path, content, sha256, size, updated_by) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE content = VALUES(content), sha256 = VALUES(sha256), size = VALUES(size), updated_by = VALUES(updated_by), updated_at = CURRENT_TIMESTAMP(3)",
              [c.rel, c.bytes, c.hash, c.bytes.length, ctx.by],
            )
          for (let i = 0; i < removedPaths.length; i += 500)
            await conn.query("DELETE FROM ds_doc WHERE path IN (?)", [removedPaths.slice(i, i + 500)])
          const paths = [...changed.map((c) => c.rel), ...removedPaths.map((r) => `-${r}`)]
          await conn.query("INSERT INTO ds_audit (actor, role, system_id, changed, removed, paths) VALUES (?, ?, ?, ?, ?, ?)", [
            ctx.by, ctx.role, ctx.system ?? null, changed.length, removedPaths.length, JSON.stringify(paths.slice(0, 2000)),
          ])
          const next = await bumpGen(conn)
          await conn.commit()
          seenGen = next
        } catch (e) {
          await conn.rollback().catch(() => {})
          await restore(conn, changed.map((c) => c.rel), removedPaths, before).catch((r) => log.error("[mysql] 恢复磁盘失败，请重启服务（会按 MySQL 重新对齐）", r))
          log.error("[mysql] 写入 MySQL 失败，已撤销这次修改", e)
          throw makeError(`保存到数据库失败，这次修改没有生效：${(e as Error).message}`)
        }
        for (const c of changed) remember(c.rel, c.hash)
        for (const r of removedPaths) index.delete(r)
      }
      if (failed) throw failure
      return result as Awaited<ReturnType<typeof fn>>
    } finally {
      await unlock(conn)
      conn.release()
    }
  })

  /** 数据库没写成：磁盘上的可编辑文件恢复成数据库里的样子，删掉这次新建的发布目录。 */
  async function restore(conn: mysql.PoolConnection, changedRel: string[], removedRel: string[], releasesBefore: Set<string>) {
    for (const rel of [...changedRel, ...removedRel]) {
      const [rows] = (await conn.query("SELECT content FROM ds_doc WHERE path = ?", [rel])) as unknown as [Array<{ content: Buffer }>]
      if (rows.length) writeFileAtomic(join(storeRoot, rel), rows[0].content)
      else removeFile(storeRoot, rel)
    }
    for (const r of releaseDirs(storeRoot)) if (!releasesBefore.has(r)) rmSync(join(storeRoot, r), { recursive: true, force: true })
  }

  kit.setStoreTransaction(storeRoot, runner)
  log.log(`[mysql] 已接入 MySQL ${cfg.host}:${cfg.port ?? 3306}/${cfg.database}`)
  return {
    async ping() { try { await pool.query("SELECT 1"); return true } catch { return false } },
    async recordView(systemId, employeeId) {
      await pool.query("INSERT INTO ds_view (system_id, employee_id) VALUES (?, ?)", [systemId, employeeId.slice(0, 64)])
      const [rows] = (await pool.query("SELECT COUNT(*) AS n FROM ds_view WHERE system_id = ?", [systemId])) as unknown as [Array<{ n: number }>]
      return Number(rows[0]?.n ?? 0)
    },
    async viewCounts() {
      const [rows] = (await pool.query("SELECT system_id, COUNT(*) AS n FROM ds_view GROUP BY system_id")) as unknown as [Array<{ system_id: string; n: number }>]
      return Object.fromEntries(rows.map((r) => [r.system_id, Number(r.n)]))
    },
    people: mysqlPeople(pool),
    oplog: mysqlOpLog(pool),
    users: mysqlUsers(pool),
    async close() { kit.setStoreTransaction!(storeRoot, undefined); await pool.end() },
  }
}

/** 数据库里登记的当前发布版本，磁盘上要有；没有时提醒（挂载目录丢了或没恢复备份）。 */
function checkReleases(root: string, log: Logger) {
  for (const id of existsSync(root) ? readdirSync(root) : []) {
    const p = join(root, id, "pointer.json")
    if (!SYSTEM_ID.test(id) || !existsSync(p)) continue
    try {
      const ptr = JSON.parse(readFileSync(p, "utf8")) as { current?: string; history?: Array<{ to?: string }> }
      const wanted = new Set([ptr.current, ...(ptr.history ?? []).map((h) => h.to)].filter(Boolean) as string[])
      const missing = [...wanted].filter((rid) => !existsSync(join(root, id, "releases", rid, "release.json")))
      if (missing.length) log.error(`[mysql] 设计系统 ${id} 的发布版本在磁盘上找不到：${missing.join("、")}。请从数据目录备份恢复 ds-store/${id}/releases/`)
    } catch { /* pointer 格式问题交给工具包报 */ }
  }
}

function connectionSecurity(cfg: MysqlConfig): Record<string, unknown> {
  const mode = cfg.ssl ?? "on"
  const out: Record<string, unknown> = {}
  if (mode === "on") out.ssl = { rejectUnauthorized: false }
  else if (mode === "verify") {
    if (!cfg.sslCa) throw new Error("MySQL ssl=verify 需要 sslCa 证书文件")
    out.ssl = { ca: readFileSync(cfg.sslCa, "utf8"), rejectUnauthorized: true }
  } else if (mode !== "off") throw new Error(`MySQL ssl 只能是 on / verify / off：${mode}`)
  if (cfg.serverPublicKeyFile) out.serverPublicKey = readFileSync(cfg.serverPublicKeyFile, "utf8")
  if (cfg.allowPublicKeyRetrieval) out.allowPublicKeyRetrieval = true
  return out
}

/** 从配置文件的 mysql 字段得到 MySQL 配置（只认配置文件，不读环境变量）。没配 host 时返回 undefined（纯文件模式）。 */
export function mysqlConfigFrom(file: Partial<MysqlConfig> | undefined): MysqlConfig | undefined {
  const host = file?.host
  if (!host) return undefined
  const cfg: MysqlConfig = {
    host,
    port: Number(file?.port ?? 3306),
    user: file?.user ?? "",
    password: file?.password,
    database: file?.database ?? "",
    connectionLimit: file?.connectionLimit,
    ssl: file?.ssl,
    sslCa: file?.sslCa,
    serverPublicKeyFile: file?.serverPublicKeyFile,
    allowPublicKeyRetrieval: file?.allowPublicKeyRetrieval,
  }
  if (!cfg.user || !cfg.database) throw new Error("MySQL 配置不完整：配置文件的 mysql 字段需要 user 和 database")
  return cfg
}
