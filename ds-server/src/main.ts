// 启动：node ds-server.mjs --config config.json
// 配置里的相对路径相对于配置文件所在目录。字段见 config.example.json 和 README。
// 部分字段可以用环境变量覆盖（优先于配置文件）：
//   DS_HOST / DS_PORT / DS_DATA_DIR / DS_PLATFORM_ADMINS（逗号分隔工号）/ DS_PIXSO_HOSTS / DS_PIXSO_ALLOW_HTTP（1 = 关联链接允许 http，仅联调）/ DS_PIXSO_URL / DS_PUBLIC_URL
//   DS_AUTH（1 = 打开权限校验，默认不开）/ DS_BASE_PATH（接口前缀，默认 /design-system-server）
//   DS_FETCH_SUBSCRIBE（组件库取数脚本 fetch-subscribe.js 的路径，内网替换时用）
//   DS_RELAY_ALLOW_PATHS（门户代发 ctx.fetch 请求的放行地址前缀，逗号分隔）
// 数据库连接只认配置文件的 mysql 字段（不读环境变量）。
// 身份：服务不做鉴权，用户字段 account / name 由前端随请求传（见 users.ts），没有身份模块、令牌文件和登录页配置。
// 管理台接口（/admin-api/*）也在这里（12-09 合并了原来的 ds-admin-server）。
import { readFileSync, statSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { mysqlConfigFrom, type MysqlConfig } from "./mysql-store"
import { startServer } from "./server"

type FileConfig = {
  host?: string
  port?: number
  dataDir: string
  resourcesKit?: string
  platformAdmins?: string[]
  pixsoHosts?: string
  /** 关联的 Pixso 链接允许 http（DS_PIXSO_ALLOW_HTTP=1，仅本地联调） */
  pixsoAllowHttp?: boolean
  /** Pixso 地址（DS_PIXSO_URL），默认 https://pixso.cn */
  pixsoUrl?: string
  /** 权限校验开关（DS_AUTH=1）：默认 false，这一期不校验 */
  auth?: boolean
  /** 接口前缀（DS_BASE_PATH），默认 /design-system-server */
  basePath?: string
  /** 本服务对外地址（协议 + 域名，不含接口前缀），写进管理 Skill 包（DS_PUBLIC_URL） */
  publicUrl?: string
  /**
   * 发布前的浏览器渲染检查（DS_RENDER_CHECK=off 关闭）：默认开，要用无头浏览器 chromium。
   * 运行环境装不了 chromium 时可以关掉：发布照常（数据校验、Agent 包自检照做），发布记录里注明没做渲染检查。
   */
  renderCheck?: boolean
  /** MySQL 连接（只认配置文件）；配置文件里有密码，权限设成只有运行用户能读 */
  mysql?: Partial<MysqlConfig>
  /** 组件库取数脚本 fetch-subscribe.js 的路径（DS_FETCH_SUBSCRIBE）：内网替换成自己的脚本时配；不配用工具包自带的演示版 */
  fetchSubscribeFile?: string
  /** 门户代发请求的放行地址前缀（DS_RELAY_ALLOW_PATHS，逗号分隔或数组），见 server.ts */
  relayAllowPaths?: string | string[]
}

const arg = (k: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined }
const explicitConfig = arg("--config") ?? process.env.DS_SERVER_CONFIG
const configPath = resolve(explicitConfig ?? "config.json")
// 配置文件读不到时不能悄悄当成「没配置」：那样 MySQL 等配置全丢，服务照样起来，只剩一条「没有配置 MySQL」的提醒。
// 指定了配置文件（--config / DS_SERVER_CONFIG）却读不到，直接报错退出；常见原因是上级目录不让运行用户（容器里是 uid 1000）进入。
const configFound = (() => {
  try { statSync(configPath); readFileSync(configPath); return true } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (!explicitConfig && code === "ENOENT") return false
    const uid = typeof process.getuid === "function" ? process.getuid() : "?"
    throw new Error(code === "EACCES"
      ? `读不到配置文件 ${configPath}：没有权限（当前用户 uid ${uid}）。检查文件和它所在的每一级目录：运行用户要能进入目录（目录至少 711）、能读文件`
      : `读不到配置文件 ${configPath}（${code ?? e}）。检查路径和挂载`)
  }
})()
const cfg = (configFound ? JSON.parse(readFileSync(configPath, "utf8")) : {}) as FileConfig
const base = configFound ? dirname(configPath) : process.cwd()
console.log(`[ds-server] 配置文件：${configFound ? configPath : "（没有，只用环境变量）"}；MySQL：${cfg.mysql?.host ? `${cfg.mysql.host}:${cfg.mysql.port ?? 3306}/${cfg.mysql.database ?? ""}` : "没配置"}`)
const env = process.env
const list = (v: string | undefined) => v?.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean)
// 环境变量里的路径按当前目录解析，配置文件里的按配置文件所在目录解析
if (env.DS_DATA_DIR) cfg.dataDir = resolve(env.DS_DATA_DIR)
if (env.DS_PLATFORM_ADMINS !== undefined) cfg.platformAdmins = list(env.DS_PLATFORM_ADMINS)
if (env.DS_PIXSO_HOSTS) cfg.pixsoHosts = env.DS_PIXSO_HOSTS
if (env.DS_PIXSO_ALLOW_HTTP !== undefined) cfg.pixsoAllowHttp = /^(1|true|on)$/i.test(env.DS_PIXSO_ALLOW_HTTP)
if (env.DS_PIXSO_URL) cfg.pixsoUrl = env.DS_PIXSO_URL
if (cfg.pixsoUrl && !/^https:\/\//.test(cfg.pixsoUrl)) throw new Error(`Pixso 地址必须是 https 地址：${cfg.pixsoUrl}`)
if (env.DS_PUBLIC_URL) cfg.publicUrl = env.DS_PUBLIC_URL
if (env.DS_AUTH !== undefined) cfg.auth = /^(1|true|on)$/i.test(env.DS_AUTH)
if (env.DS_RENDER_CHECK !== undefined) cfg.renderCheck = !/^(0|false|off|no)$/i.test(env.DS_RENDER_CHECK.trim())
if (env.DS_BASE_PATH !== undefined) cfg.basePath = env.DS_BASE_PATH
if (env.DS_FETCH_SUBSCRIBE) cfg.fetchSubscribeFile = resolve(env.DS_FETCH_SUBSCRIBE)
if (env.DS_RELAY_ALLOW_PATHS !== undefined) cfg.relayAllowPaths = env.DS_RELAY_ALLOW_PATHS
if (cfg.publicUrl && !/^https?:\/\//.test(cfg.publicUrl)) throw new Error(`对外地址必须是 http(s) 地址：${cfg.publicUrl}`)
if (!cfg.dataDir) throw new Error(`没有数据目录：配置文件 ${configPath} 里的 dataDir，或环境变量 DS_DATA_DIR`)
const here = dirname(fileURLToPath(import.meta.url))
const abs = (p: string | undefined) => (p ? resolve(base, p) : undefined)

if (!cfg.auth) console.warn("[ds-server] 注意：权限校验没开（auth: false），所有人都能管理设计系统、使用管理台")
else if (!cfg.platformAdmins?.length) console.warn("[ds-server] 注意：没有配置平台管理员（platformAdmins），只有各设计系统登记的管理员能编辑")

if (cfg.renderCheck === false) console.warn("[ds-server] 注意：发布前的浏览器渲染检查已关闭（renderCheck: false），发布时不检查组件渲染")

// 渲染检查关闭时：换成只返回一条提醒的空实现（不是 RENDER_SKIPPED，不会拦发布；提醒写进发布记录）
const renderOff = cfg.renderCheck === false
  ? async () => [{ code: "RENDER_DISABLED", level: "warning" as const, file: "", path: "", message: "后台关闭了浏览器渲染检查（renderCheck: false），本次没有检查组件渲染" }]
  : undefined

await startServer({
  host: process.env.DS_HOST ?? cfg.host ?? "127.0.0.1",
  port: Number(process.env.DS_PORT ?? cfg.port ?? 4390),
  dataDir: abs(cfg.dataDir)!,
  resourcesKit: abs(cfg.resourcesKit) ?? resolve(here, "../resources/design-system-kit"),
  platformAdmins: cfg.platformAdmins ?? [],
  pixsoHosts: cfg.pixsoHosts,
  pixsoAllowHttp: cfg.pixsoAllowHttp === true,
  pixsoUrl: cfg.pixsoUrl,
  publicUrl: cfg.publicUrl,
  fetchSubscribeFile: abs(cfg.fetchSubscribeFile),
  relayAllowPaths: cfg.relayAllowPaths,
  auth: cfg.auth === true,
  basePath: cfg.basePath,
  mysql: mysqlConfigFrom(cfg.mysql),
  ...(renderOff ? { render: renderOff } : {}),
})
