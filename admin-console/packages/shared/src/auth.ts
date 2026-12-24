// 登录与用户信息（按《设计系统接入统一登录门户方案》）。管理台、设计系统页共用。
//   · 唯一数据源：localStorage.userInfo（门户登录页写入）。不读 Cookie、不读 Authorization、不读 uiplusToken 等任何其他键；
//     （例外：网关接口要的 uiplusToken 请求头由各自的调用处读，见 admin 的 userSearch.ts、portal 的 relay.ts）；
//   · 登录页固定 /signIn/index.html（同域），整页跳转；过期走方案 A：删 userInfo → 重新登录（页面开着时过期由 startSessionGuard 处理）；
//   · 后端不鉴权：有身份时每个请求的查询串带 account（工号）、name（姓名），见 withUserParams。

export type UserInfo = {
  account: string; nickName: string; dept: string[]; deptCode: string[]
  roleID: string; roles: string[]; uid: number; userID: string
  loginTime?: number; expireTime?: number        // 字段照抄，勿增删
}

const USER_KEY = 'userInfo'
const LOGIN_PAGE = '/signIn/index.html'

type Storage = { getItem: (k: string) => string | null }
const storage = (): Storage | null => {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

/** 解析 + 校验：account、nickName 都非空才算有效；expireTime（毫秒时间戳，兼容写成字符串）已过（严格比较）视为未登录 */
export function parseUserInfo(raw: string | null, now = Date.now()): UserInfo | null {
  if (!raw) return null
  let u: unknown
  try { u = JSON.parse(raw) } catch { return null }
  if (!u || typeof u !== 'object') return null
  const v = u as UserInfo
  if (typeof v.account !== 'string' || !v.account || typeof v.nickName !== 'string' || !v.nickName) return null
  const expire = v.expireTime == null ? NaN : parseFloat(String(v.expireTime))
  if (now > expire) return null      // 没有或不是数字时是 NaN，比较恒为假，视为未过期
  return v
}

// 唯一数据源：localStorage.userInfo
export function getUserInfo(): UserInfo | null {
  try { return parseUserInfo(storage()?.getItem(USER_KEY) ?? null) } catch { return null }
}
export function isLoggedIn(): boolean { return getUserInfo() !== null }

export function redirectToLogin(): void {
  localStorage.setItem('login_redirect', window.location.href)      // 记住来路（深链）
  window.location.href = `${LOGIN_PAGE}?model=web&redirect=${encodeURIComponent(window.location.href)}`
}
export function redirectToLogout(): void {
  localStorage.removeItem(USER_KEY)
  redirectToLogin()
}

// ---- 页面开着时登录过期 ----
const CHECK_MS = 15_000
let guarding = false
let leaving = false

/** 登录还有效返回 true；守卫打开后发现没登录或已过期：删 userInfo 并跳登录页（只跳一次），返回 false */
export function checkSession(): boolean {
  if (!guarding || isLoggedIn()) return true
  if (!leaving) {
    leaving = true
    redirectToLogout()
  }
  return false
}
/** 发请求前调用：过期就跳登录页并抛错，避免用过期身份（或变成匿名）发出请求 */
export function assertSession(): void {
  if (!checkSession()) throw new Error('登录已过期，正在跳转登录页…')
}
/** 打开守卫（要求登录的页面调用一次）：立即检查，之后定时、切回页面、别的标签页退出登录时再检查。返回当前是否已登录 */
export function startSessionGuard(): boolean {
  if (!guarding) {
    guarding = true
    setInterval(checkSession, CHECK_MS)
    window.addEventListener('focus', checkSession)
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkSession() })
    window.addEventListener('pageshow', (e) => { if (e.persisted) { leaving = false; checkSession() } })   // 从登录页按「后退」回来
    subscribeUserInfo(checkSession)
  }
  return checkSession()
}

/** 地址后面拼上用户字段 account / name（GET、POST 一视同仁）；没有身份时原样返回（匿名） */
export function withUserParams(url: string, user: UserInfo | null = getUserInfo()): string {
  if (!user) return url
  const q = new URLSearchParams({ account: user.account, ...(user.nickName ? { name: user.nickName } : {}) })
  const hash = url.indexOf('#')
  const [base, frag] = hash >= 0 ? [url.slice(0, hash), url.slice(hash)] : [url, '']
  return `${base}${base.includes('?') ? '&' : '?'}${q}${frag}`
}

/** 身份变了（别的标签页登录/登出、Octo 写入了新的 userInfo）时回调；返回取消函数 */
const listeners = new Set<(u: UserInfo | null) => void>()
export function subscribeUserInfo(cb: (u: UserInfo | null) => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}
export function notifyUserInfoChanged(): void {
  const u = getUserInfo()
  for (const cb of [...listeners]) {
    try { cb(u) } catch (e) { console.warn('[auth] 回调出错', e) }
  }
}
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === USER_KEY || e.key === null) notifyUserInfoChanged() })
