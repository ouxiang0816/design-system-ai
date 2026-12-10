// 测试用：按统一登录门户方案，用户字段 account / name 拼在每个请求的查询串上（后端不校验）。
// 测试里沿用「令牌」做人名的简写：USERS[令牌] = 这个人的工号和姓名。
export type Who = { account: string; name?: string }
export const USERS: Record<string, Who> = {
  "t-admin": { account: "E1001" },
  "t-a": { account: "E1001" },
  "t-b": { account: "E1002" },
  "t-member": { account: "E2002" },
  "t-platform": { account: "E9000", name: "平台" },
}
/** 地址后面拼上这个人的 account / name；tok 为空或不认识时原样返回（匿名） */
export function as(tok: string | null | undefined, p: string) {
  const u = tok ? USERS[tok] : undefined
  if (!u) return p
  const q = new URLSearchParams({ account: u.account, ...(u.name ? { name: u.name } : {}) })
  const [path, hash] = p.split("#")
  return `${path}${path.includes("?") ? "&" : "?"}${q}${hash !== undefined ? `#${hash}` : ""}`
}
