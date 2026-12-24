// utils/auth.ts：只从 localStorage.userInfo 读身份；过期严格比较、缺 expireTime 视为未过期；请求拼 account / name。
import { expect, test } from "bun:test"
import { parseUserInfo, withUserParams, type UserInfo } from "../src/auth.ts"

const user = (over: Partial<UserInfo> = {}): UserInfo => ({ account: "z00123456", nickName: "张三", dept: [], deptCode: [], roleID: "", roles: [], uid: 1, userID: "u1", ...over })

test("account、nickName 都非空才有效；坏 JSON、非对象视为未登录", () => {
  expect(parseUserInfo(JSON.stringify(user()))?.account).toBe("z00123456")
  expect(parseUserInfo(JSON.stringify(user({ nickName: "" })))).toBeNull()
  expect(parseUserInfo(JSON.stringify(user({ account: "" })))).toBeNull()
  expect(parseUserInfo("{oops")).toBeNull()
  expect(parseUserInfo("null")).toBeNull()
  expect(parseUserInfo(null)).toBeNull()
})

test("过期：Date.now() > expireTime（严格，无提前量）；缺 expireTime 视为未过期", () => {
  const t = 1_800_000_000_000
  expect(parseUserInfo(JSON.stringify(user({ expireTime: t })), t)).not.toBeNull()
  expect(parseUserInfo(JSON.stringify(user({ expireTime: t })), t + 1)).toBeNull()
  expect(parseUserInfo(JSON.stringify(user({ expireTime: t })), t - 60_000)).not.toBeNull() // 不再提前 5 分钟算过期
  expect(parseUserInfo(JSON.stringify(user()), Number.MAX_SAFE_INTEGER)).not.toBeNull()
})

test("请求拼 account、name（编码）；已有查询串用 &；# 后面保留；匿名原样返回", () => {
  expect(withUserParams("/api/list", user())).toBe(`/api/list?account=z00123456&name=${encodeURIComponent("张三").replace(/%20/g, "+")}`)
  expect(withUserParams("/api/x?a=1#h", user())).toBe(`/api/x?a=1&account=z00123456&name=${encodeURIComponent("张三")}#h`)
  expect(withUserParams("/api/list", null)).toBe("/api/list")
})

test("过期时间是毫秒时间戳，写成字符串也认；不是数字视为未过期", () => {
  const raw = (expireTime: unknown) => JSON.stringify({ ...user(), expireTime })
  expect(parseUserInfo(raw(1798082135786), 1798082135787)).toBeNull()
  expect(parseUserInfo(raw("1798082135786"), 1798082135787)).toBeNull()
  expect(parseUserInfo(raw("1798082135786"), 1798082135786)).not.toBeNull()
  expect(parseUserInfo(raw(""), 1798082135787)).not.toBeNull()
  expect(parseUserInfo(raw(null), 1798082135787)).not.toBeNull()
})
