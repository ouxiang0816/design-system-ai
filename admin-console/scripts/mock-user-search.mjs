// 本机联调用的人员搜索接口（规范 USER_SEARCH_API_URL 的替身）：GET /user-search?keyword=
// 姓名或工号包含关键字就算匹配，返回规范字段结构的列表（dept / deptCode 给空数组），最多 20 条。
// vite 开发服务（packages/admin/vite.config.ts）和 serve-dist.mjs 共用；正式构建不含它。
import { readFileSync } from 'node:fs'

const people = JSON.parse(readFileSync(new URL('./mock-people.json', import.meta.url), 'utf8'))

export function handleUserSearch(req, res) {
  const kw = (new URL(req.url ?? '/', 'http://localhost').searchParams.get('keyword') ?? '').trim().toLowerCase()
  const hits = kw ? people.filter((p) => p.nickName.toLowerCase().includes(kw) || p.account.toLowerCase().includes(kw)) : []
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(hits.slice(0, 20).map((p) => ({ account: p.account, nickName: p.nickName, dept: [], deptCode: [] }))))
}
