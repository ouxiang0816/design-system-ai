// 管理台调后台（ds-server 的 /design-system-server/admin-api/*）。
// 本机开发（npm run dev）：走 Vite 代理的 /api（工具包服务）。构建产物默认调 /design-system-server/admin-api（VITE_API_BASE 可改）。
// 身份（统一登录门户方案）：后台不鉴权；有身份时每个请求的查询串带 account、name（来自 localStorage.userInfo）。
// 后台权限校验这一期默认不开；开了以后按工号判断是不是平台管理员，缺 account 或不是返回 403（没有 401）。
import { assertSession, withUserParams } from '@ds-web/shared/auth'
import { ApiError, type ImportRecord, type ImportResult, type InspectResult, type ListingPatch, type OpEntry, type OpQuery, type Person, type SystemDetail, type SystemSummary } from '../types/api'

const API = import.meta.env.VITE_API_BASE ?? (import.meta.env.DEV ? '/api' : '/design-system-server/admin-api')

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  assertSession()
  const res = await fetch(withUserParams(`${API}${path}`), { cache: 'no-store', credentials: 'same-origin', ...init })
  const text = await res.text()
  let body: { errors?: { code: string; message: string }[]; error?: string; detail?: unknown } & Record<string, unknown> = {}
  try {
    body = text ? JSON.parse(text) : {}
  } catch {
    throw new ApiError(res.ok ? '服务返回的不是 JSON' : `服务出错（${res.status}）`, res.status, 'BAD_RESPONSE')
  }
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
  /** 删除设计系统：从列表里去掉，文件移到服务器的 ds-trash/（可手工找回） */
  deleteSystem: (id: string) => call<{ ok: true; name: string }>(`/systems/${encodeURIComponent(id)}`, { method: 'DELETE' }),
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
  /** 人员管理：名单、新增（姓名 + 工号）、改姓名、删除 */
  people: () => call<{ people: Person[] }>('/people').then((r) => r.people),
  addPerson: (p: { employeeId: string; name: string }) => call<{ person: Person }>('/people', json('POST', p)).then((r) => r.person),
  renamePerson: (employeeId: string, name: string) => call<{ person: Person }>(`/people/${encodeURIComponent(employeeId)}`, json('PATCH', { name })).then((r) => r.person),
  removePerson: (employeeId: string) => call<{ ok: true }>(`/people/${encodeURIComponent(employeeId)}`, { method: 'DELETE' }),
  /** 操作记录：新的在前，before 传上一页最后一条的 id 往后翻 */
  oplog: (q: OpQuery) => {
    const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]))
    return call<{ entries: OpEntry[]; types: string[] }>(`/oplog${qs.size ? `?${qs}` : ''}`)
  },
  /** 只检查，不写入 */
  inspect: (file: File) => call<InspectResult>('/inspect', upload(file)),
  /** 导入；草稿在上次导入后被改过时需要 confirm */
  importPackage: (file: File, confirm: boolean) => call<ImportResult>(`/import${confirm ? '?confirm=1' : ''}`, upload(file)),
}

/** 预览页、封面图的地址（走同一个代理）。iframe / <img> 的子资源带不上用户字段，后台对这几类只读地址不设门槛 */
export const urls = {
  cover: (id: string, stamp?: string) => `${API}/systems/${encodeURIComponent(id)}/cover${stamp ? `?v=${encodeURIComponent(stamp)}` : ''}`,
  inspectPage: (previewId: string, rel: string) => `${API}/inspect/${previewId}/site/${rel.split('/').map(encodeURIComponent).join('/')}`,
  releasePage: (id: string, rel: string) => `${API}/systems/${encodeURIComponent(id)}/releases/current/site/${rel.split('/').map(encodeURIComponent).join('/')}`,
}
