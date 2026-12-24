import { assertSession } from '@ds-web/shared/auth'

// 人员搜索（新增人员用）：前端直接调规范里的 USER_SEARCH_API_URL（和管理台同域名），不经后端。
// 登录凭据：浏览器自动带 cookie，另加 uiplusToken 请求头（门户登录后写在 localStorage.uiplusToken）。
// 规范要求「必须转发浏览器凭据、只能由用户会话触发、禁止在服务端链路使用」：credentials: 'include'。
// 地址写在代码里：同域名的统一网关路径（和管理台同域，不跨域）。本机联调由 vite.config.ts 和 scripts/serve-dist.mjs 提供同一路径的 mock。
// 接口：GET /main/rest.root/workspace/user/getW3UserByAccounts?keyword=xxx → { content: { <键>: [{ id, account, nickName, dept: [], userID }] }, success, errorCode, errorMessage }

export type PersonSearchResult = { account: string; nickName: string; dept: string[] }

const USER_SEARCH_API = '/main/rest.root/workspace/user/getW3UserByAccounts'
const TIMEOUT_MS = 8000

const uiplusToken = (): string => {
  try { return localStorage.getItem('uiplusToken') ?? '' } catch { return '' }
}

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x ?? '').trim()) : [])

type SearchResponse = { content?: unknown; success?: boolean; errorCode?: number; errorMessage?: string | null }

/** content 是对象，人员数组挂在里面的某个键下（键名不固定）：把所有数组合在一起，按工号去重 */
function parsePeople(body: SearchResponse): PersonSearchResult[] {
  if (body?.success === false) throw new Error(body.errorMessage || `搜索服务出错（${body.errorCode ?? '未知'}）`)
  const lists = Object.values(body?.content ?? {}).filter(Array.isArray) as Record<string, unknown>[][]
  const byAccount = new Map<string, PersonSearchResult>()
  for (const o of lists.flat()) {
    const account = String(o?.account ?? '').trim()
    const nickName = String(o?.nickName ?? '').trim()
    if (account && nickName && !byAccount.has(account)) byAccount.set(account, { account, nickName, dept: strList(o.dept) })
  }
  return [...byAccount.values()]
}

/** 部门展示：dept[3] 后面用方括号带上 dept[1]，如「示例小组[示例产品线]」；缺的那级不显示 */
export const deptLabel = (dept: string[]): string => `${dept[3] ?? ''}${dept[1] ? `[${dept[1]}]` : ''}`

/** 单次搜索（防抖在组件里做）；超时 8 秒；网络错、超时、非 2xx、success 为 false 都抛错 */
export async function searchPeople(keyword: string, signal?: AbortSignal): Promise<PersonSearchResult[]> {
  assertSession()
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  signal?.addEventListener('abort', () => ctrl.abort())
  try {
    const sep = USER_SEARCH_API.includes('?') ? '&' : '?'
    const token = uiplusToken()
    const res = await fetch(`${USER_SEARCH_API}${sep}keyword=${encodeURIComponent(keyword)}`, {
      credentials: 'include',
      cache: 'no-store',
      headers: token ? { uiplusToken: token } : {},
      signal: ctrl.signal,
    })
    if (!res.ok) throw new Error(`搜索服务出错（${res.status}）`)
    return parsePeople(await res.json())
  } finally {
    clearTimeout(timer)
  }
}
