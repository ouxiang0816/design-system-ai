import { useState } from 'react'
import { api } from '../api/client'
import { Cover } from '../components/Cover'
import { DeleteSystemModal } from '../components/DeleteSystemModal'
import { ListingDrawer } from '../components/ListingDrawer'
import { Button, Card, Empty, ErrorNote, Spinner, StatusBadge } from '../components/ui'
import { fmtTime, fmtVersion } from '../constants/format'
import { useAsync } from '../hooks/useAsync'
import { go, href } from '../hooks/useHashRoute'
import { adminsLabel, usePeople } from '../hooks/usePeople'
import { useViewMode, type ViewMode } from '../hooks/useViewMode'
import type { Person, SystemSummary } from '../types/api'

const versionText = (s: SystemSummary) => `${s.version ? `V${fmtVersion(s.version)}` : '未发布'}${s.unpublished && s.version ? ' · 有新草稿' : ''}`

/** 设计系统管理：默认列表，可切换成封面卡片；每个设计系统可编辑上架信息、删除 */
export function SystemsPage() {
  const { data, error, loading, reload } = useAsync(api.systems, [])
  const [editing, setEditing] = useState<SystemSummary | null>(null)
  const [removing, setRemoving] = useState<SystemSummary | null>(null)
  const [mode, setMode] = useViewMode()
  const { byId } = usePeople()
  const actions = { onEdit: setEditing, onDelete: setRemoving }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">设计系统管理</h1>
          <p className="mt-1 text-sm text-slate-500">导入后在 Octo 的设计系统页编辑和发布；这里管理上架信息和启用状态。</p>
        </div>
        <div className="flex items-center gap-3">
          <ViewSwitch mode={mode} onChange={setMode} />
          <Button tone="primary" onClick={() => go({ page: 'import' })}>导入设计系统</Button>
        </div>
      </header>
      {loading && !data && <Spinner />}
      {error && <ErrorNote error={error} onRetry={reload} />}
      {data && !data.length && (
        <Empty title="还没有设计系统">
          用转化 Skill 导出 .dsimport 导入包后，<a className="text-brand hover:underline" href={href({ page: 'import' })}>在这里导入</a>。
        </Empty>
      )}
      {data && data.length > 0 && (mode === 'list' ? <SystemTable systems={data} byId={byId} {...actions} /> : <SystemCards systems={data} byId={byId} {...actions} />)}
      {editing && <ListingDrawer key={editing.id} system={editing} open onClose={() => setEditing(null)} onSaved={reload} />}
      {removing && <DeleteSystemModal system={removing} onClose={() => setRemoving(null)} onDeleted={reload} />}
    </div>
  )
}

function ViewSwitch({ mode, onChange }: { mode: ViewMode; onChange: (m: ViewMode) => void }) {
  const item = (m: ViewMode, label: string, icon: string) => (
    <button
      type="button"
      aria-pressed={mode === m}
      title={label}
      onClick={() => onChange(m)}
      className={`flex h-7 items-center gap-1 rounded-md px-2.5 text-[13px] transition ${mode === m ? 'bg-white font-medium text-slate-900 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-700'}`}
    >
      <span aria-hidden className="text-xs">{icon}</span>{label}
    </button>
  )
  return (
    <div className="flex h-9 items-center gap-0.5 rounded-lg bg-slate-100 p-1" role="group" aria-label="视图">
      {item('list', '列表', '☰')}
      {item('cards', '卡片', '▦')}
    </div>
  )
}

type ViewProps = { systems: SystemSummary[]; byId: Map<string, Person>; onEdit: (s: SystemSummary) => void; onDelete: (s: SystemSummary) => void }

function SystemTable({ systems, byId, onEdit, onDelete }: ViewProps) {
  return (
    <Card className="overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-left text-xs text-slate-400">
            <th className="px-5 py-2.5 font-normal">设计系统</th>
            <th className="px-4 py-2.5 font-normal">状态</th>
            <th className="px-4 py-2.5 font-normal">当前版本</th>
            <th className="px-4 py-2.5 font-normal">作者</th>
            <th className="px-4 py-2.5 font-normal">管理员</th>
            <th className="px-4 py-2.5 font-normal">最近导入</th>
            <th className="px-5 py-2.5 text-right font-normal">操作</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {systems.map((s) => (
            <tr key={s.id} className={`hover:bg-slate-50/60 ${s.status === 'disabled' ? 'text-slate-400' : ''}`}>
              <td className="px-5 py-3">
                <a href={href({ page: 'system', id: s.id })} className="group flex items-center gap-3">
                  <Cover system={s} small className="aspect-video w-16 shrink-0 rounded-md ring-1 ring-slate-200" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-900 group-hover:text-brand">{s.name}</span>
                    <span className="block truncate text-xs text-slate-400">{s.id}{s.default ? ' · 默认' : ''}</span>
                  </span>
                </a>
              </td>
              <td className="px-4 py-3"><StatusBadge status={s.status} /></td>
              <td className="px-4 py-3 whitespace-nowrap text-slate-600">{versionText(s)}</td>
              <td className="max-w-32 truncate px-4 py-3 text-slate-600">{s.author || '—'}</td>
              <td className="max-w-40 truncate px-4 py-3 text-slate-600" title={s.admins?.join('、')}>{adminsLabel(s.admins, byId)}</td>
              <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-500">{fmtTime(s.lastImport)}</td>
              <td className="px-5 py-3">
                <div className="flex justify-end gap-2">
                  <Button className="h-8 px-3" onClick={() => onEdit(s)}>编辑上架信息</Button>
                  <Button className="h-8 px-3" tone="danger" onClick={() => onDelete(s)}>删除</Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

function SystemCards({ systems, byId, onEdit, onDelete }: ViewProps) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-5">
      {systems.map((s) => (
        <article key={s.id} className={`group flex flex-col overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 transition hover:shadow-md ${s.status === 'disabled' ? 'opacity-70' : ''}`}>
          <a href={href({ page: 'system', id: s.id })} className="block" aria-label={`查看 ${s.name}`}>
            <Cover system={s} className="aspect-video w-full" />
          </a>
          <div className="flex flex-1 flex-col gap-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <a href={href({ page: 'system', id: s.id })} className="text-[15px] font-semibold text-slate-900 hover:text-brand">{s.name}</a>
              <StatusBadge status={s.status} />
            </div>
            <p className="line-clamp-2 min-h-[2.5em] text-[13px] text-slate-500">{s.description || '还没有介绍'}</p>
            <dl className="grid grid-cols-2 gap-y-1 text-xs text-slate-500">
              <dt className="text-slate-400">当前版本</dt><dd>{versionText(s)}</dd>
              <dt className="text-slate-400">作者</dt><dd className="truncate">{s.author || '—'}</dd>
              <dt className="text-slate-400">最近导入</dt><dd>{fmtTime(s.lastImport)}</dd>
              <dt className="text-slate-400">管理员</dt><dd className="truncate">{adminsLabel(s.admins, byId)}</dd>
            </dl>
            <div className="mt-auto flex items-center justify-between gap-2 pt-2">
              <span className="truncate text-xs text-slate-400">{s.id}{s.default ? ' · 默认' : ''}</span>
              <div className="flex shrink-0 gap-2">
                <Button className="px-3" tone="danger" onClick={() => onDelete(s)}>删除</Button>
                <Button className="px-3" onClick={() => onEdit(s)}>编辑上架信息</Button>
              </div>
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}
