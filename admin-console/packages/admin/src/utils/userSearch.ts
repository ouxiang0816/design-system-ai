import { assertSession } from '@ds-web/shared/auth'

// 人员搜索（新增人员用）：前端直接调规范里的 USER_SEARCH_API_URL（和管理台同域名），不经后端。
// 登录凭据：浏览器自动带 cookie，另加 uiplusToken 请求头（门户登录后写在 localStorage.uiplusToken）。
// 规范要求「必须转发浏览器凭据、只能由用户会话触发、禁止在服务端链路使用」：credentials: 'include'。
// 地址：构建时传 VITE_USER_SEARCH_API_URL（真实地址）；不传走同源 /user-search（本机联调的 mock，见 vite.config.ts 和 scripts/serve-dist.mjs）。
// 参数名是 account。⚠️ 返回的外层包装还没确认：兼容人员列表和单个人员对象，对照真接口不一致时只改本文件。

export type PersonSearchResult = { account: string; nickName: string; dept: string[]; deptCode: string[] }

const USER_SEARCH_API = import.meta.env.VITE_USER_SEARCH_API_URL || '/user-search'
const TIMEOUT_MS = 8000

const uiplusToken = (): string => {
  try { return localStorage.getItem('uiplusToken') ?? '' } catch { return '' }
}

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [])

/** 外层包装还没确认：兼容直接是数组、直接是一个人员对象，或放在 content / data / list / records 里 */
function unwrap(body: unknown): unknown[] {
  if (Array.isArray(body)) return body
  if (body && typeof body === 'object') {
    if ('account' in body) return [body]
    for (const k of ['content', 'data', 'list', 'records', 'items']) {
      const v = (body as Record<string, unknown>)[k]
      if (Array.isArray(v)) return v
      if (v && typeof v === 'object') {
        const inner = unwrap(v)
        if (inner.length) return inner
      }
    }
  }
  return []
}

/** 单次搜索（防抖在组件里做）；超时 8 秒；网络错、超时、非 2xx 都抛错 */
export async function searchPeople(keyword: string, signal?: AbortSignal): Promise<PersonSearchResult[]> {
  assertSession()
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  signal?.addEventListener('abort', () => ctrl.abort())
  try {
    const sep = USER_SEARCH_API.includes('?') ? '&' : '?'
    const token = uiplusToken()
    const res = await fetch(`${USER_SEARCH_API}${sep}account=${encodeURIComponent(keyword)}`, {
      credentials: 'include',
      cache: 'no-store',
      headers: token ? { uiplusToken: token } : {},
      signal: ctrl.signal,
    })
    if (!res.ok) throw new Error(`搜索服务出错（${res.status}）`)
    return unwrap(await res.json())
      .map((r) => {
        const o = (r ?? {}) as Record<string, unknown>
        return { account: String(o.account ?? '').trim(), nickName: String(o.nickName ?? '').trim(), dept: strList(o.dept), deptCode: strList(o.deptCode) }
      })
      .filter((p) => p.account && p.nickName)
  } finally {
    clearTimeout(timer)
  }
}
