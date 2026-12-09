// 启动：node ds-server.mjs --config config.json
// 配置里的相对路径相对于配置文件所在目录。字段见 config.example.json 和 README。
// 容器部署时可以只用环境变量覆盖（优先于配置文件）：
//   DS_HOST / DS_PORT / DS_DATA_DIR / DS_PLATFORM_ADMINS（逗号分隔工号）/ DS_IDENTITY_MODULE / DS_IDENTITY_TOKENS_FILE
//   DS_PIXSO_HOSTS / DS_LOGIN_URL（单点登录页，未登录时随 401 返回）/ DS_MYSQL_*（见 mysql-store.ts）
// 管理台接口（/admin-api/*）也在这里（12-09 合并了原来的 ds-admin-server）。
import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { moduleIdentity, moduleProfiles, tokensFileIdentity, tokensFileProfiles } from "./identity"
import { mysqlConfigFrom, type MysqlConfig } from "./mysql-store"
import { startServer } from "./server"

type FileConfig = {
  host?: string
  port?: number
  dataDir: string
  resourcesKit?: string
  platformAdmins?: string[]
  identity: { module?: string; tokensFile?: string }
  pixsoHosts?: string
  /** Pixso 地址（DS_PIXSO_URL），默认 https://pixso.cn */
  pixsoUrl?: string
  /** 单点登录页地址，{return} 换成登录后回到的页面；未登录时随 401 返回 */
  loginUrl?: string
  /** 本服务对外地址，写进管理 Skill 包（DS_PUBLIC_URL） */
  publicUrl?: string
  /** MySQL 连接；环境变量 DS_MYSQL_HOST / PORT / USER / PASSWORD / DATABASE 优先，密码建议只放环境变量 */
  mysql?: Partial<MysqlConfig>
}

const arg = (k: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined }
const configPath = resolve(arg("--config") ?? process.env.DS_SERVER_CONFIG ?? "config.json")
const cfg = (existsSync(configPath) ? JSON.parse(readFileSync(configPath, "utf8")) : {}) as FileConfig
const base = existsSync(configPath) ? dirname(configPath) : process.cwd()
const env = process.env
const list = (v: string | undefined) => v?.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean)
// 环境变量里的路径按当前目录解析，配置文件里的按配置文件所在目录解析
if (env.DS_DATA_DIR) cfg.dataDir = resolve(env.DS_DATA_DIR)
if (env.DS_PLATFORM_ADMINS !== undefined) cfg.platformAdmins = list(env.DS_PLATFORM_ADMINS)
if (env.DS_IDENTITY_MODULE) cfg.identity = { module: resolve(env.DS_IDENTITY_MODULE) }
else if (env.DS_IDENTITY_TOKENS_FILE) cfg.identity = { tokensFile: resolve(env.DS_IDENTITY_TOKENS_FILE) }
if (env.DS_PIXSO_HOSTS) cfg.pixsoHosts = env.DS_PIXSO_HOSTS
if (env.DS_PIXSO_URL) cfg.pixsoUrl = env.DS_PIXSO_URL
if (cfg.pixsoUrl && !/^https:\/\//.test(cfg.pixsoUrl)) throw new Error(`Pixso 地址必须是 https 地址：${cfg.pixsoUrl}`)
if (env.DS_LOGIN_URL) cfg.loginUrl = env.DS_LOGIN_URL
if (env.DS_PUBLIC_URL) cfg.publicUrl = env.DS_PUBLIC_URL
if (cfg.publicUrl && !/^https?:\/\//.test(cfg.publicUrl)) throw new Error(`对外地址必须是 http(s) 地址：${cfg.publicUrl}`)
if (cfg.loginUrl && !/^https?:\/\//.test(cfg.loginUrl)) throw new Error(`登录页地址必须是 http(s) 地址：${cfg.loginUrl}`)
if (!cfg.dataDir) throw new Error(`没有数据目录：配置文件 ${configPath} 里的 dataDir，或环境变量 DS_DATA_DIR`)
const here = dirname(fileURLToPath(import.meta.url))
const abs = (p: string | undefined) => (p ? resolve(base, p) : undefined)

if (!cfg.identity?.module && !cfg.identity?.tokensFile) throw new Error("配置缺少 identity：module（内网身份模块）或 tokensFile（仅联调用）；容器里用 DS_IDENTITY_MODULE")
const identify = cfg.identity.module ? await moduleIdentity(abs(cfg.identity.module)!) : tokensFileIdentity(abs(cfg.identity.tokensFile)!)
// 管理员的名字和头像：身份模块里的 profiles 导出（对接权限管理平台）；联调时从 tokens.json 读
const profiles = cfg.identity.module ? await moduleProfiles(abs(cfg.identity.module)!) : tokensFileProfiles(abs(cfg.identity.tokensFile)!)
if (cfg.identity.module && !profiles) console.warn("[ds-server] 注意：身份模块没有导出 profiles，设计系统页的作者只显示工号、默认头像")
if (!cfg.identity.module) console.warn("[ds-server] 注意：正在用 tokensFile 认证（仅联调用），正式环境请配置 identity.module")
if (!cfg.platformAdmins?.length) console.warn("[ds-server] 注意：没有配置平台管理员（platformAdmins），只有各设计系统登记的管理员能编辑")

await startServer({
  host: process.env.DS_HOST ?? cfg.host ?? "127.0.0.1",
  port: Number(process.env.DS_PORT ?? cfg.port ?? 4390),
  dataDir: abs(cfg.dataDir)!,
  resourcesKit: abs(cfg.resourcesKit) ?? resolve(here, "../resources/design-system-kit"),
  platformAdmins: cfg.platformAdmins ?? [],
  identify,
  profiles,
  pixsoHosts: cfg.pixsoHosts,
  pixsoUrl: cfg.pixsoUrl,
  loginUrl: cfg.loginUrl,
  publicUrl: cfg.publicUrl,
  mysql: mysqlConfigFrom(cfg.mysql),
})
