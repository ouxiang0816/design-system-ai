// 用户身份获取（前端，无登录无鉴权）——按内网《用户信息获取逻辑》实现。
// 设计系统页、管理台两个网页共用。本模块不做登录、不做鉴权、不写任何 localStorage 键（只读宿主写入的值）：
//   ① 读当前用户身份：宿主回发的值（内存）和 localStorage.userInfo 两个候选里择优；
//   ② userInfo.expireTime（毫秒时间戳）提前 leadMs 视为过期，过期后通过 postMessage 握手向宿主重新要一次。
// 协议：子页面 → 宿主 {type:"onLoad"}；宿主 → 子页面 {type:"userInfo", data:{…}}（整包对象 / 整包 JSON 字符串 / data 是 JSON 字符串三种都认）。

export type UserInfo = {
  account: string
  nickName: string
  dept: string[]
  deptCode: string[]
  roleID: string
  roles: string[]
  uid: number
  userID: string
  loginTime?: number
  expireTime?: number
}

type Win = {
  parent: unknown
  postMessage?: unknown
  addEventListener: (type: string, fn: (e: any) => void, opts?: unknown) => void
  removeEventListener: (type: string, fn: (e: any) => void) => void
}
export type UserChannelEnv = {
  window: Win & { parent: { postMessage: (msg: unknown, origin: string) => void } | Win }
  document: { readyState: string }
  localStorage: { getItem: (k: string) => string | null }
  now?: () => number
  warn?: (...a: unknown[]) => void
  setTimeout?: (fn: () => void, ms: number) => unknown
  clearTimeout?: (t: any) => void
}
export type UserChannelOptions = {
  /** 提前量：expireTime 前多少毫秒就算过期，默认 5 分钟；0 关闭 */
  leadMs?: number
  /** 刷新等宿主回发的超时，默认 2000ms（宿主可能要现查最新身份） */
  refreshTimeoutMs?: number
  /** 刷新失败后的冷却时间，默认 30s（冷却期内不再发 onLoad，防宿主无响应时播报风暴） */
  cooldownMs?: number
}

const USER_KEY = "userInfo"
const TOKEN_KEY = "uiplusToken"

/** account、nickName 都非空才算有效身份 */
function valid(v: unknown): UserInfo | null {
  if (!v || typeof v !== "object") return null
  const u = v as UserInfo
  return typeof u.account === "string" && u.account && typeof u.nickName === "string" && u.nickName ? u : null
}
const parse = (s: unknown): unknown => {
  if (typeof s !== "string") return s
  try { return JSON.parse(s) } catch { return undefined }
}
/** 宿主回发的消息 → 身份；三种形态都认，别的一律 null（静默忽略） */
export function userInfoFromMessage(raw: unknown): UserInfo | null {
  const msg = parse(raw) as { type?: unknown; data?: unknown } | undefined
  if (!msg || typeof msg !== "object" || msg.type !== "userInfo") return null
  return valid(parse(msg.data))
}

export function createUserChannel(env: UserChannelEnv, opts: UserChannelOptions = {}) {
  const leadMs = opts.leadMs ?? 300_000
  const refreshTimeoutMs = opts.refreshTimeoutMs ?? 2000
  const cooldownMs = opts.cooldownMs ?? 30_000
  const now = env.now ?? (() => Date.now())
  const warn = env.warn ?? ((...a: unknown[]) => console.warn(...a))
  const setT = env.setTimeout ?? ((fn, ms) => setTimeout(fn, ms))
  const clearT = env.clearTimeout ?? ((t) => clearTimeout(t))
  const win = env.window
  const embedded = () => win.parent !== win

  let hostUserInfo: UserInfo | null = null
  const subscribers = new Set<(u: UserInfo) => void>()
  const waiters = new Set<(u: UserInfo | null) => void>()
  let inFlight: Promise<UserInfo | null> | null = null
  let failedAt = -Infinity
  let started = false

  const expired = (u: UserInfo) => typeof u.expireTime === "number" && now() > u.expireTime - leadMs
  const expireOf = (u: UserInfo) => (typeof u.expireTime === "number" ? u.expireTime : Infinity)
  const fromStorage = (): UserInfo | null => {
    try { return valid(parse(env.localStorage.getItem(USER_KEY))) } catch { return null }
  }
  const best = (list: UserInfo[]) => list.reduce<UserInfo | null>((a, b) => (!a || expireOf(b) > expireOf(a) ? b : a), null)

  let hostToken = ""

  /** 候选择优：未过期者里取 expireTime 最大；全过期时取 expireTime 最大（降级用旧值） */
  function pick(): { user: UserInfo | null; stale: boolean } {
    const all = [hostUserInfo, fromStorage()].filter((x): x is UserInfo => !!x)
    if (!all.length) return { user: null, stale: false }
    const fresh = all.filter((u) => !expired(u))
    if (fresh.length) return { user: best(fresh), stale: false }
    return { user: best(all), stale: true }
  }

  function onMessage(e: { source?: unknown; data?: unknown }) {
    if (e.source === win) return
    const d = e.data as { type?: unknown; data?: unknown } | null
    // 跨域内嵌时本页读不到宿主 localStorage 的 uiplusToken：宿主可另发 { type: "uiplusToken", data }，存内存备用（待内网开发确认）
    if (d && typeof d === "object" && d.type === "uiplusToken") {
      if (typeof d.data === "string" && d.data) hostToken = d.data
      return
    }
    const u = userInfoFromMessage(e.data)
    if (!u) return
    hostUserInfo = u // 后发覆盖先发
    for (const w of [...waiters]) w(u)
    for (const cb of [...subscribers]) {
      try { cb(u) } catch (err) { warn("[user] 订阅回调出错", err) }
    }
  }

  const postOnLoad = () => {
    try { (win.parent as { postMessage: (m: unknown, o: string) => void }).postMessage({ type: "onLoad" }, "*") } catch {}
  }

  /** 等下一条有效 userInfo 回发（可选先补发 onLoad），超时得 null */
  function waitHost(timeoutMs: number, post: boolean): Promise<UserInfo | null> {
    return new Promise<UserInfo | null>((resolve) => {
      let timer: unknown
      const got = (u: UserInfo | null) => {
        waiters.delete(got)
        clearT(timer)
        resolve(u)
      }
      waiters.add(got)
      timer = setT(() => got(null), timeoutMs)
      if (post) postOnLoad()
    })
  }
  /** 并发的 ensure / refresh 共享同一个 in-flight，结束后清空 */
  function shared(run: () => Promise<UserInfo | null>) {
    if (inFlight) return inFlight
    inFlight = run().finally(() => { inFlight = null })
    return inFlight
  }

  /** 刷新：立即补发 onLoad，等回发；失败沿用旧值、一条 warn；失败后冷却期内直接复用失败结果 */
  function refreshUserInfo(): Promise<UserInfo | null> {
    if (inFlight) return inFlight
    if (now() - failedAt < cooldownMs) return Promise.resolve(pick().user)
    if (!embedded()) {
      failedAt = now()
      warn("[user] 刷新失败，沿用旧值")
      return Promise.resolve(pick().user)
    }
    return shared(() => waitHost(refreshTimeoutMs, true).then((u) => {
      if (u) return u
      failedAt = now()
      warn("[user] 刷新失败，沿用旧值")
      return pick().user
    }))
  }

  /** 同步择优；命中过期值时后台触发一次刷新（不阻塞本次返回） */
  function getUserInfo(): UserInfo | null {
    const { user, stale } = pick()
    if (stale) void refreshUserInfo()
    return user
  }

  /** 已有身份立即返回；iframe 里没有身份时先等一次握手（深链 / 刷新直进、身份晚于页面逻辑的场景） */
  async function ensureUserInfo(timeoutMs = 800): Promise<UserInfo | null> {
    const u = getUserInfo()
    if (u || !embedded()) return u
    // 入口的 onLoad 播报已经发过：这里只等；还没启动（没调 initUserChannel）时补发一次
    return (await shared(() => waitHost(timeoutMs, !started))) ?? pick().user
  }

  function initUserChannel() {
    if (started) return
    started = true
    win.addEventListener("message", onMessage)
    if (!embedded()) return
    if (env.document.readyState === "complete") postOnLoad()
    else win.addEventListener("load", postOnLoad, { once: true })
  }

  const getUiplusToken = () => {
    let local = ""
    try { local = env.localStorage.getItem(TOKEN_KEY) ?? "" } catch {}
    return local || hostToken
  }
  function subscribeUserInfo(cb: (u: UserInfo) => void) {
    subscribers.add(cb)
    return () => { subscribers.delete(cb) }
  }

  return { initUserChannel, getUserInfo, getUiplusToken, ensureUserInfo, refreshUserInfo, subscribeUserInfo, _onMessage: onMessage }
}

// ---------------------------------------------------------------- 页面里直接用的单例
const channel = typeof window === "undefined"
  ? null
  : createUserChannel({ window: window as never, document, localStorage: window.localStorage })
const need = () => {
  if (!channel) throw new Error("user.ts 只能在浏览器里用")
  return channel
}
export const initUserChannel = () => need().initUserChannel()
export const getUserInfo = () => need().getUserInfo()
// 联调用（本机没有内网单点登录）：页面地址带 ?token=<测试令牌> 时记在内存里，宿主没给令牌时用它。
// 不用 Cookie：Octo 里是跨站 iframe，SameSite Cookie 带不过去。正式环境不带这个参数，不受影响。
let devToken = ""
export const setDevToken = (t: string) => { devToken = t }
export const getUiplusToken = () => need().getUiplusToken() || devToken
export const ensureUserInfo = (timeoutMs?: number) => need().ensureUserInfo(timeoutMs)
export const refreshUserInfo = () => need().refreshUserInfo()
export const subscribeUserInfo = (cb: (u: UserInfo) => void) => need().subscribeUserInfo(cb)

/**
 * 按工号拿头像：https://w3.huawei.com/w3lab/rest/yellowpage/face/{account 去掉第一个字符}/120
 * 返回的就是图片本身，直接当 <img src> 用，不经 fetch；加载失败换默认头像（只换一次，见 avatarFallback）。
 */
export const avatarUrl = (account: string) => `https://w3.huawei.com/w3lab/rest/yellowpage/face/${encodeURIComponent(account.slice(1))}/120`
/** <img onError={avatarFallback(默认图)}>：只替换一次，防止默认图也加载失败时来回触发 */
export const avatarFallback = (fallback: string) => (e: { currentTarget: HTMLImageElement }) => {
  const img = e.currentTarget
  if (img.dataset.fallback) return
  img.dataset.fallback = "1"
  img.src = fallback
}
