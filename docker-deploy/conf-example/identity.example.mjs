// 身份模块示例：放到 $BASE_DIR/conf/identity.mjs。
// 两个后台都会加载它：管理台后端的配置里写相对路径 "identity": { "module": "identity.mjs" }（按配置文件所在目录找）；
// ds-server 由部署脚本用环境变量 DS_IDENTITY_MODULE 指向它（$BASE_DIR/conf 挂在容器的 /etc/ds-server）。
// 约定：默认导出 async (req) => ({ employeeId, name }) 或 null（未登录 → 401）。
// 工号必须由凭证解析出来，不要信任请求里自报的工号。
// 只能用 Node 自带模块（node:*）和全局 fetch；需要第三方包时，把包放在 conf/node_modules 下。
//
// 会收到两种凭证：
// 1. Octo 桌面端：Authorization: Bearer <Octo 的登录令牌>。就是 Octo 登录后拿到的 uiplustoken
//    （Octo 访问自己的登录服务时放在 uiplustoken 请求头里的那个值，见补丁 07 / auth-login.ts）。
//    这里要调用内网登录服务，用这个令牌换出工号（例如 Octo 用的 token 校验 / 用户信息接口）。
// 2. 管理台网页：浏览器自动带上的内网单点登录 Cookie。
// 两种凭证都只能由登录服务校验后得出工号，后台不能自己解析或相信请求里写的工号。

const SSO_VERIFY_URL = process.env.SSO_VERIFY_URL ?? "http://sso.example.internal/api/verify" // 改成内网单点登录的校验接口

function credentialOf(req) {
  const auth = String(req.headers.authorization ?? "")
  const m = auth.match(/^Bearer\s+(.+)$/i)
  if (m) return m[1].trim()                       // Octo 桌面端转发时带的凭证
  const c = String(req.headers.cookie ?? "").match(/(?:^|;\s*)SSO_TOKEN=([^;]+)/) // 管理台网页：内网单点登录的 Cookie 名按实际改
  return c ? decodeURIComponent(c[1]) : undefined
}

const cache = new Map() // 凭证 → { user, until }，减少对单点登录的调用
export default async function identify(req) {
  const token = credentialOf(req)
  if (!token) return null
  const hit = cache.get(token)
  if (hit && hit.until > Date.now()) return hit.user
  // 按内网登录服务的要求传令牌：Octo 的登录服务用 uiplustoken 请求头，单点登录可能用 Authorization 或 Cookie
  const r = await fetch(SSO_VERIFY_URL, { headers: { authorization: `Bearer ${token}`, uiplustoken: token } })
  if (!r.ok) return null
  const body = await r.json()                     // 按内网接口的返回字段改
  const user = body?.employeeId ? { employeeId: String(body.employeeId), name: body.name ?? "" } : null
  if (user) cache.set(token, { user, until: Date.now() + 5 * 60_000 })
  return user
}

// ---------------------------------------------------------------------------------------------
// 可选：管理员的名字和头像（对接权限管理平台）。Octo 设计系统页的卡片和详情页头部「作者」用它显示。
// 约定：导出 async (ids: string[]) => ({ [工号]: { name, avatar } })；avatar 是图片地址（https://… 或 data:），没有可以省略。
// 后台每 10 分钟最多查一次同一个工号；查不到或接口出错时只显示工号和默认头像，不影响其他功能。
// 不导出 profiles 也能用，启动日志会提示一句。
const PROFILE_URL = process.env.PROFILE_URL ?? "http://perm.example.internal/api/users" // 改成权限管理平台的批量查人接口

export async function profiles(ids) {
  const r = await fetch(`${PROFILE_URL}?ids=${encodeURIComponent(ids.join(","))}`)
  if (!r.ok) return {}
  const list = await r.json()                     // 按内网接口的返回字段改，例如 [{ employeeId, name, avatarUrl }]
  return Object.fromEntries((Array.isArray(list) ? list : []).map((u) => [String(u.employeeId), { name: u.name, avatar: u.avatarUrl }]))
}
