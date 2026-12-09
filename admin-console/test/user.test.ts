// 身份模块单测（bun test）：择优算法、过期刷新、冷却去重、leadMs 边界、三种消息形态。
import { describe, expect, test } from "bun:test"
import { createUserChannel, userInfoFromMessage, type UserInfo } from "../src/utils/user.ts"

const MIN = 60_000
const user = (over: Partial<UserInfo> = {}): UserInfo => ({ account: "z00123456", nickName: "张三", dept: [], deptCode: [], roleID: "", roles: [], uid: 1, userID: "u1", ...over })

function setup(o: { embedded?: boolean; stored?: UserInfo | string | null; ready?: string } = {}) {
  let t = 1_000_000_000_000
  const timers: { at: number; fn: () => void; id: number }[] = []
  let seq = 0
  const toParent: unknown[] = []
  const listeners: Record<string, ((e: any) => void)[]> = {}
  const parent = { postMessage: (m: unknown) => toParent.push(m) }
  const win: any = { addEventListener: (k: string, fn: any) => (listeners[k] ??= []).push(fn), removeEventListener() {} }
  win.parent = o.embedded === false ? win : parent
  const store: Record<string, string> = {}
  if (o.stored) store.userInfo = typeof o.stored === "string" ? o.stored : JSON.stringify(o.stored)
  const warns: unknown[][] = []
  const ch = createUserChannel({
    window: win, document: { readyState: o.ready ?? "complete" }, localStorage: { getItem: (k) => store[k] ?? null },
    now: () => t, warn: (...a) => warns.push(a),
    setTimeout: (fn, ms) => { const id = ++seq; timers.push({ at: t + ms, fn, id }); return id },
    clearTimeout: (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1) },
  })
  const advance = async (ms: number) => {
    t += ms
    for (const x of timers.filter((x) => x.at <= t)) { timers.splice(timers.indexOf(x), 1); x.fn() }
    await Promise.resolve(); await Promise.resolve(); await new Promise((r) => setTimeout(r, 0))
  }
  const hostSend = (data: unknown, source: unknown = parent) => { for (const fn of listeners.message ?? []) fn({ data, source }) }
  return { ch, toParent, warns, advance, hostSend, store, win, listeners, now: () => t }
}

describe("用户身份模块", () => {
  test("独立打开 + 未过期本地值：直接用，无握手、无输出", () => {
    const s = setup({ embedded: false, stored: user({ expireTime: 1_000_000_000_000 + 10 * MIN }) })
    s.ch.initUserChannel()
    expect(s.ch.getUserInfo()?.account).toBe("z00123456")
    expect(s.toParent).toEqual([])
    expect(s.warns).toEqual([])
  })

  test("iframe 内入口发一次 onLoad；页面没加载完时等 load 再发", () => {
    const a = setup()
    a.ch.initUserChannel()
    expect(a.toParent).toEqual([{ type: "onLoad" }])
    const b = setup({ ready: "loading" })
    b.ch.initUserChannel()
    expect(b.toParent).toEqual([])
    for (const fn of b.listeners.load ?? []) fn({})
    expect(b.toParent).toEqual([{ type: "onLoad" }])
  })

  test("本地值过期 + iframe：触发刷新，宿主回发字符串形态的新值后 getUserInfo 返回新值（压过过期旧值），订阅回调触发一次", async () => {
    const s = setup({ stored: user({ account: "old0001", expireTime: 1_000_000_000_000 - 1 }) })
    s.ch.initUserChannel()
    s.toParent.length = 0
    const seen: string[] = []
    s.ch.subscribeUserInfo((u) => seen.push(u.account))
    expect(s.ch.getUserInfo()?.account).toBe("old0001") // 降级用旧值
    expect(s.toParent).toEqual([{ type: "onLoad" }]) // 立即补发
    s.hostSend(JSON.stringify({ type: "userInfo", data: user({ account: "new0001", expireTime: s.now() + 60 * MIN }) }))
    await s.advance(0)
    expect(s.ch.getUserInfo()?.account).toBe("new0001")
    expect(seen).toEqual(["new0001"])
    expect(s.store.userInfo).toContain("old0001") // 不写回 localStorage
  })

  test("宿主不回发：2s 后仍返回旧值、只有一条 warn；冷却期内反复调用不再发 onLoad；冷却过后再试", async () => {
    const s = setup({ stored: user({ expireTime: 1 }) })
    s.ch.initUserChannel()
    s.toParent.length = 0
    s.ch.getUserInfo()
    await s.advance(2000)
    expect(s.warns).toEqual([["[user] 刷新失败，沿用旧值"]])
    for (let i = 0; i < 5; i++) expect(s.ch.getUserInfo()?.account).toBe("z00123456")
    await s.ch.refreshUserInfo()
    expect(s.toParent).toEqual([{ type: "onLoad" }])
    expect(s.warns.length).toBe(1)
    await s.advance(30_000)
    s.ch.getUserInfo()
    expect(s.toParent.length).toBe(2)
  })

  test("leadMs：还有 3 分钟过期（小于默认 5 分钟提前量）就要刷新；leadMs=0 时不刷新", () => {
    const a = setup({ stored: user({ expireTime: 1_000_000_000_000 + 3 * MIN }) })
    a.ch.getUserInfo()
    expect(a.toParent).toEqual([{ type: "onLoad" }])
    const b = setup({ stored: user({ expireTime: 1_000_000_000_000 + 3 * MIN }) })
    const ch = createUserChannel({ window: b.win, document: { readyState: "complete" }, localStorage: { getItem: (k) => b.store[k] ?? null }, now: b.now }, { leadMs: 0 })
    ch.getUserInfo()
    expect(b.toParent).toEqual([])
  })

  test("expireTime 缺失视为永不过期；两个未过期候选取 expireTime 大的", () => {
    const s = setup({ stored: user({ account: "noexp01" }) })
    expect(s.ch.getUserInfo()?.account).toBe("noexp01")
    expect(s.toParent).toEqual([])
    const t = setup({ stored: user({ account: "local01", expireTime: 1_000_000_000_000 + 20 * MIN }) })
    t.ch.initUserChannel()
    t.hostSend({ type: "userInfo", data: user({ account: "host001", expireTime: 1_000_000_000_000 + 10 * MIN }) })
    expect(t.ch.getUserInfo()?.account).toBe("local01")
  })

  test("清空 localStorage 且非嵌入：null；非嵌入且过期：沿用旧值", async () => {
    expect(setup({ embedded: false }).ch.getUserInfo()).toBeNull()
    const s = setup({ embedded: false, stored: user({ expireTime: 1 }) })
    expect(s.ch.getUserInfo()?.account).toBe("z00123456")
    expect(s.toParent).toEqual([])
  })

  test("跨源 iframe 无本地值：ensureUserInfo 等初次握手；超时返回 null", async () => {
    const s = setup()
    s.ch.initUserChannel()
    const p = s.ch.ensureUserInfo()
    s.hostSend({ type: "userInfo", data: JSON.stringify(user({ account: "host002" })) })
    expect((await p)?.account).toBe("host002")
    const t = setup()
    t.ch.initUserChannel()
    const q = t.ch.ensureUserInfo()
    await t.advance(800)
    expect(await q).toBeNull()
  })

  test("并发 ensure / refresh 共享同一个 in-flight，只发一次 onLoad", async () => {
    const s = setup({ stored: user({ expireTime: 1 }) })
    const a = s.ch.refreshUserInfo(), b = s.ch.refreshUserInfo()
    expect(a).toBe(b)
    expect(s.toParent).toEqual([{ type: "onLoad" }])
    s.ch.initUserChannel()
    s.hostSend({ type: "userInfo", data: user({ account: "fresh01", expireTime: s.now() + MIN * 60 }) })
    expect((await a)?.account).toBe("fresh01")
  })

  test("无关 / 非法消息、自己发给自己的消息一律忽略；宿主主动推送照常更新并广播", () => {
    const s = setup()
    s.ch.initUserChannel()
    const seen: string[] = []
    s.ch.subscribeUserInfo((u) => seen.push(u.account))
    s.hostSend("not json")
    s.hostSend({ type: "other", data: user() })
    s.hostSend({ type: "userInfo", data: { account: "", nickName: "x" } })
    s.hostSend({ type: "userInfo", data: user({ account: "self001" }) }, s.win)
    expect(seen).toEqual([])
    s.hostSend({ type: "userInfo", data: user({ account: "push001" }) })
    expect(seen).toEqual(["push001"])
    expect(s.ch.getUserInfo()?.account).toBe("push001")
  })

  test("消息三种形态都认", () => {
    const u = user()
    expect(userInfoFromMessage({ type: "userInfo", data: u })?.account).toBe(u.account)
    expect(userInfoFromMessage(JSON.stringify({ type: "userInfo", data: u }))?.account).toBe(u.account)
    expect(userInfoFromMessage({ type: "userInfo", data: JSON.stringify(u) })?.account).toBe(u.account)
    expect(userInfoFromMessage({ type: "userInfo", data: "{bad" })).toBeNull()
  })

  test("localStorage 里的值不是 JSON 或缺 account / nickName：视为无值", () => {
    expect(setup({ embedded: false, stored: "{oops" }).ch.getUserInfo()).toBeNull()
    expect(setup({ embedded: false, stored: user({ nickName: "" }) }).ch.getUserInfo()).toBeNull()
  })

  test("宿主下发 uiplusToken 消息：本地无令牌时 getUiplusToken 用它；本地有就用本地；不影响 userInfo", () => {
    const s = setup({ stored: user() })
    s.ch.initUserChannel()
    expect(s.ch.getUiplusToken()).toBe("")
    s.hostSend({ type: "uiplusToken", data: "tok-1" })
    expect(s.ch.getUiplusToken()).toBe("tok-1")
    expect(s.ch.getUserInfo()?.account).toBe("z00123456")
    s.hostSend({ type: "uiplusToken", data: 42 })
    expect(s.ch.getUiplusToken()).toBe("tok-1")
    s.store.uiplusToken = "local-tok"
    expect(s.ch.getUiplusToken()).toBe("local-tok")
  })
})
