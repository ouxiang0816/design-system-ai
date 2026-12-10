import { Fragment, useCallback, useEffect, useState } from 'react'
import { api } from '../api/client'
import { Avatar } from '../components/Avatar'
import { Button, Card, Empty, ErrorNote, Spinner } from '../components/ui'
import { fmtTime } from '../constants/format'
import { useAsync } from '../hooks/useAsync'
import { href } from '../hooks/useHashRoute'
import { usePeople } from '../hooks/usePeople'
import type { OpEntry } from '../types/api'

const PAGE = 50
const selectCls = 'h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-700 outline-none focus:border-brand focus:ring-2 focus:ring-brand/15'

/** 类型 → 标签颜色：发布 / 回滚 / 停用这类影响使用的操作醒目一些 */
const TONE: Record<string, string> = {
  发布: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  回滚: 'bg-amber-50 text-amber-700 ring-amber-200',
  停用: 'bg-red-50 text-red-600 ring-red-200',
  删除人员: 'bg-red-50 text-red-600 ring-red-200',
  导入: 'bg-brand/10 text-brand ring-brand/20',
}

/** 操作记录：谁、什么时候、做了什么、改了哪个设计系统、改了什么（点一行展开详情） */
export function OplogPage() {
  const systems = useAsync(api.systems, [])
  const { data: people, byId } = usePeople()
  const [filter, setFilter] = useState({ type: '', system: '', actor: '' })
  const [entries, setEntries] = useState<OpEntry[]>([])
  const [types, setTypes] = useState<string[]>([])
  const [state, setState] = useState<{ loading: boolean; error?: Error; more: boolean }>({ loading: true, more: false })
  const [open, setOpen] = useState<Set<number>>(new Set())

  const load = useCallback(async (before?: number) => {
    setState((s) => ({ ...s, loading: true, error: undefined }))
    try {
      const r = await api.oplog({ ...filter, before, limit: PAGE })
      setTypes(r.types)
      setEntries((old) => (before ? [...old, ...r.entries] : r.entries))
      setState({ loading: false, more: r.entries.length === PAGE })
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error: error as Error }))
    }
  }, [filter])
  useEffect(() => { void load() }, [load])

  const toggle = (id: number) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const who = (id: string) => byId.get(id)?.name ?? id

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <header>
        <h1 className="text-xl font-semibold text-slate-900">操作记录</h1>
        <p className="mt-1 text-sm text-slate-500">管理后台的导入、上架信息、封面、人员变更，以及 Octo 设计系统页里的发布和回滚。点一行看编辑详情。</p>
      </header>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
          <select className={selectCls} aria-label="操作类型" value={filter.type} onChange={(e) => setFilter({ ...filter, type: e.target.value })}>
            <option value="">全部类型</option>
            {types.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select className={selectCls} aria-label="设计系统" value={filter.system} onChange={(e) => setFilter({ ...filter, system: e.target.value })}>
            <option value="">全部设计系统</option>
            {(systems.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select className={selectCls} aria-label="操作人" value={filter.actor} onChange={(e) => setFilter({ ...filter, actor: e.target.value })}>
            <option value="">全部操作人</option>
            {(people ?? []).map((p) => <option key={p.employeeId} value={p.employeeId}>{p.name}（{p.employeeId}）</option>)}
          </select>
          {(filter.type || filter.system || filter.actor) && <Button className="h-9 px-3" onClick={() => setFilter({ type: '', system: '', actor: '' })}>清除筛选</Button>}
        </div>

        {state.error && <div className="p-5"><ErrorNote error={state.error} onRetry={() => void load()} /></div>}
        {!state.error && !state.loading && !entries.length && <Empty title="没有操作记录">{filter.type || filter.system || filter.actor ? '换个筛选条件试试。' : '导入、修改上架信息、增删人员、发布后会记在这里。'}</Empty>}
        {entries.length > 0 && (
          <table className="w-full table-fixed text-sm">
            <colgroup><col className="w-40" /><col className="w-32" /><col className="w-28" /><col className="w-36" /><col /></colgroup>
            <thead>
              <tr className="text-left text-xs text-slate-400">
                <th className="px-5 py-2.5 font-normal">操作时间</th>
                <th className="px-5 py-2.5 font-normal">操作人</th>
                <th className="px-5 py-2.5 font-normal">操作类型</th>
                <th className="px-5 py-2.5 font-normal">设计系统</th>
                <th className="px-5 py-2.5 font-normal">编辑详情</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const expanded = open.has(e.id)
                return (
                  <Fragment key={e.id}>
                    <tr className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50/60 ${expanded ? 'bg-slate-50/60' : ''}`} onClick={() => toggle(e.id)} aria-expanded={expanded}>
                      <td className="px-5 py-3 text-xs whitespace-nowrap text-slate-500">{fmtTime(e.at)}</td>
                      <td className="px-5 py-3">
                        <div className="flex min-w-0 items-center gap-2" title={e.actor}>
                          <Avatar employeeId={e.actor} className="size-6" />
                          <span className="truncate text-slate-700">{who(e.actor)}</span>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <span className={`inline-flex h-6 items-center rounded-full px-2.5 text-xs whitespace-nowrap ring-1 ${TONE[e.type] ?? 'bg-slate-50 text-slate-600 ring-slate-200'}`}>{e.type}</span>
                      </td>
                      <td className="truncate px-5 py-3 text-slate-600">
                        {e.systemId ? <a className="hover:text-brand hover:underline" href={href({ page: 'system', id: e.systemId })} onClick={(ev) => ev.stopPropagation()}>{e.systemName ?? e.systemId}</a> : <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-5 py-3 text-slate-700">
                        <div className="flex items-center justify-between gap-3">
                          <span className="truncate">{e.summary}</span>
                          {e.details.length > 0 && <span className="shrink-0 text-xs text-slate-400">{expanded ? '收起' : '详情'}</span>}
                        </div>
                      </td>
                    </tr>
                    {expanded && e.details.length > 0 && (
                      <tr className="bg-slate-50/60">
                        <td colSpan={5} className="px-5 pb-4">
                          <ul className="flex flex-col gap-1 rounded-lg bg-white px-4 py-3 text-[13px] leading-relaxed text-slate-600 ring-1 ring-slate-200">
                            {e.details.map((d, i) => <li key={i} className="break-all">{d}</li>)}
                            <li className="pt-1 text-xs text-slate-400">操作人工号 {e.actor}{e.systemId ? ` · 设计系统标识 ${e.systemId}` : ''}</li>
                          </ul>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        )}
        {state.loading && <div className="px-5"><Spinner /></div>}
        {!state.loading && state.more && (
          <div className="flex justify-center border-t border-slate-100 py-3">
            <Button onClick={() => void load(entries.at(-1)?.id)}>加载更多</Button>
          </div>
        )}
      </Card>
    </div>
  )
}
