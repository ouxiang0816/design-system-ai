// 本机联调用的人员搜索接口（统一网关 /main/rest.root/workspace/user/getW3UserByAccounts 的替身）：GET ?keyword=
// 姓名或工号包含关键字就算匹配，返回结构和真接口一致（人员数组在 content 的某个键下），部门是假数据，最多 20 条。
// vite 开发服务（packages/admin/vite.config.ts）和 serve-dist.mjs 共用；正式构建不含它。
import { readFileSync } from 'node:fs'

const people = JSON.parse(readFileSync(new URL('./mock-people.json', import.meta.url), 'utf8'))

export function handleUserSearch(req, res) {
  const kw = (new URL(req.url ?? '/', 'http://localhost').searchParams.get('keyword') ?? '').trim().toLowerCase()
  const hits = kw ? people.filter((p) => p.nickName.toLowerCase().includes(kw) || p.account.toLowerCase().includes(kw)) : []
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  const list = hits.slice(0, 20).map((p, i) => ({ id: i + 1, account: p.account, nickName: p.nickName, dept: ['示例公司', '示例产品线', '示例部门', '示例小组'], userID: `uuid~${p.account}` }))
  res.end(JSON.stringify({ content: { [kw]: list }, success: true, errorCode: 200, errorMessage: null }))
}
