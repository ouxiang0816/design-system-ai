import { useState } from 'react'
import { api } from '../api/client'
import { Cover } from '../components/Cover'
import { ListingDrawer } from '../components/ListingDrawer'
import { Button, Empty, ErrorNote, Spinner, StatusBadge } from '../components/ui'
import { fmtTime, fmtVersion } from '../constants/format'
import { useAsync } from '../hooks/useAsync'
import { go, href } from '../hooks/useHashRoute'
import type { SystemSummary } from '../types/api'

/** 设计系统列表：封面卡片，显示状态、版本、作者、最近导入；可直接编辑上架信息 */
export function SystemsPage() {
  const { data, error, loading, reload } = useAsync(api.systems, [])
  const [editing, setEditing] = useState<SystemSummary | null>(null)
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">设计系统</h1>
          <p className="mt-1 text-sm text-slate-500">导入后在 Octo 的设计系统页编辑和发布；这里管理上架信息和启用状态。</p>
        </div>
        <Button tone="primary" onClick={() => go({ page: 'import' })}>导入设计系统</Button>
      </header>
      {loading && !data && <Spinner />}
      {error && <ErrorNote error={error} onRetry={reload} />}
      {data && !data.length && (
        <Empty title="还没有设计系统">
          用转化 Skill 导出 .dsimport 导入包后，<a className="text-brand hover:underline" href={href({ page: 'import' })}>在这里导入</a>。
        </Empty>
      )}
      {data && data.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-5">
          {data.map((s) => (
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
                  <dt className="text-slate-400">当前版本</dt><dd>{s.version ? `V${fmtVersion(s.version)}` : '未发布'}{s.unpublished && s.version ? ' · 有新草稿' : ''}</dd>
                  <dt className="text-slate-400">作者</dt><dd className="truncate">{s.author || '—'}</dd>
                  <dt className="text-slate-400">最近导入</dt><dd>{fmtTime(s.lastImport)}</dd>
                  <dt className="text-slate-400">管理员</dt><dd className="truncate">{s.admins?.length ? s.admins.join('、') : '超级管理员'}</dd>
                </dl>
                <div className="mt-auto flex items-center justify-between pt-2">
                  <span className="text-xs text-slate-400">{s.id}{s.default ? ' · 默认' : ''}</span>
                  <Button onClick={() => setEditing(s)}>编辑上架信息</Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {editing && <ListingDrawer key={editing.id} system={editing} open onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  )
}
