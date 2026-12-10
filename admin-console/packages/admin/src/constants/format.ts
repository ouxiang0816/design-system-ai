export const inputCls = 'h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-brand focus:ring-2 focus:ring-brand/15'

export const fmtTime = (iso?: string) => (iso ? new Date(iso).toLocaleString('zh-CN', { hour12: false }) : '—')

/** 版本号按 1.0、1.1、1.2 显示：末位是 0 时省略（内部仍是 x.y.z），和 Octo 设计系统页一致 */
export const fmtVersion = (v?: string | null) => String(v ?? '').replace(/^(\d+\.\d+)\.0$/, '$1')
