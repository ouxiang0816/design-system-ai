// 工具包服务的调用。
// 本机开发：走 Vite 代理的 /api（代理负责加令牌）。
// 部署在后台服务上（内网迁移）：构建时 VITE_API_BASE=/admin-api，身份由后台按登录凭证（Cookie / Authorization）判断，只有平台管理员能用。
// 12-09：管理台和设计系统页共用一个后端 ds-server（原 ds-admin-server 已合并进去），接口路径不变。
import { getUiplusToken } from '../utils/user'
import { ApiError, type ImportRecord, type ImportResult, type InspectResult, type ListingPatch, type SystemDetail, type SystemSummary } from '../types/api'

const API = import.meta.env.VITE_API_BASE ?? '/api'

// 未登录（401）：后台配置了单点登录页（DS_LOGIN_URL）时，带上当前页面地址跳去登录，登录完回到这里。
// 30 秒内跳过一次还是 401（比如 Cookie 没带到这个域名），就不再跳，停在页面上显示原因，避免来回跳转。
const LOGIN_MARK = 'ds-admin-login-redirect'
export function loginRedirect(loginUrl: unknown) {
  if (typeof loginUrl !== 'string' || !/^https?:\/\//.test(loginUrl)) return false
  const last = Number(sessionStorage.getItem(LOGIN_MARK) ?? 0)
  if (Date.now() - last < 30_000) return false
  sessionStorage.setItem(LOGIN_MARK, String(Date.now()))
  const back = encodeURIComponent(location.href)
  location.assign(loginUrl.includes('{return}') ? loginUrl.replaceAll('{return}', back) : loginUrl)
  return true
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  // x-ds-request：后台的防跨站检查要求浏览器发的写请求带这个头（别的网站跨站提交时带不上）
  const headers = new Headers(init?.headers)
  headers.set('x-ds-request', '1')
  // 身份：有门户写的 uiplusToken 时用 Authorization 带上；没有时靠同域 Cookie。后台按工号判断是不是平台管理员
  const token = getUiplusToken()
  if (token && !headers.has('authorization')) headers.set('authorization', `Bearer ${token}`)
  const res = await fetch(`${API}${path}`, { cache: 'no-store', credentials: 'same-origin', ...init, headers })
  const text = await res.text()
  let body: { errors?: { code: string; message: string }[]; error?: string; detail?: unknown } & Record<string, unknown> = {}
  try {
    body = text ? JSON.parse(text) : {}
  } catch {
    throw new ApiError(res.ok ? '服务返回的不是 JSON' : `服务出错（${res.status}）`, res.status, 'BAD_RESPONSE')
  }
  if (res.ok) sessionStorage.removeItem(LOGIN_MARK)
  if (res.status === 401 && loginRedirect(body.loginUrl)) throw new ApiError('正在跳转到登录页…', 401, 'LOGIN_REDIRECT')
  if (!res.ok) {
    const e = body.errors?.[0]
    throw new ApiError(e?.message ?? body.error ?? `请求失败（${res.status}）`, res.status, e?.code ?? 'ERROR', body.detail)
  }
  return body as T
}

const json = (method: string, data: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
const upload = (file: Blob, type?: string): RequestInit => ({ method: 'POST', headers: { 'content-type': type || 'application/zip' }, body: file })

export const api = {
  systems: () => call<{ systems: SystemSummary[] }>('/systems').then((r) => r.systems),
  system: (id: string) => call<{ system: SystemDetail }>(`/systems/${encodeURIComponent(id)}`).then((r) => r.system),
  imports: (id: string) => call<{ imports: ImportRecord[] }>(`/systems/${encodeURIComponent(id)}/imports`).then((r) => r.imports),
  updateListing: (id: string, patch: ListingPatch) =>
    call<{ system: SystemSummary }>(`/systems/${encodeURIComponent(id)}/listing`, json('PATCH', patch)).then((r) => r.system),
  setCover: (id: string, file: File) => call<{ cover: string }>(`/systems/${encodeURIComponent(id)}/cover`, { ...upload(file, file.type), method: 'PUT' }),
  /** 当前发布版本的组件列表（只读预览用） */
  releaseComponents: async (id: string) => {
    const site = (rel: string) => fetch(urls.releasePage(id, rel), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`读取 ${rel} 失败（${r.status}）`))))
    const ix = (await site('components/index.json')) as { items: string[] }
    return Promise.all(ix.items.map(async (rel) => {
      const s = (await site(`components/${rel}`)) as { id: string; name: string; title: string; group: string; summary?: string; status?: string; preview?: { file?: string } }
      const folder = rel.split('/').slice(0, -1).join('/')
      const file = s.preview?.file ?? `${s.title}-${s.name}.html`
      return { id: s.id, name: s.title, enName: s.name, group: s.group, summary: s.summary ?? '', status: s.status, url: urls.releasePage(id, `components/${folder}/${file}`) }
    }))
  },
  /** 只检查，不写入 */
  inspect: (file: File) => call<InspectResult>('/inspect', upload(file)),
  /** 导入；草稿在上次导入后被改过时需要 confirm */
  importPackage: (file: File, confirm: boolean) => call<ImportResult>(`/import${confirm ? '?confirm=1' : ''}`, upload(file)),
}

/** 预览页、封面图的地址（走同一个代理） */
export const urls = {
  cover: (id: string, stamp?: string) => `${API}/systems/${encodeURIComponent(id)}/cover${stamp ? `?v=${encodeURIComponent(stamp)}` : ''}`,
  inspectPage: (previewId: string, rel: string) => `${API}/inspect/${previewId}/site/${rel.split('/').map(encodeURIComponent).join('/')}`,
  releasePage: (id: string, rel: string) => `${API}/systems/${encodeURIComponent(id)}/releases/current/site/${rel.split('/').map(encodeURIComponent).join('/')}`,
}
