import { useState } from 'react'
import { api } from '../api/client'
import { ComponentPreview } from '../components/ComponentPreview'
import { Cover } from '../components/Cover'
import { DeleteSystemModal } from '../components/DeleteSystemModal'
import { ListingDrawer } from '../components/ListingDrawer'
import { Button, Card, ErrorNote, SectionTitle, Spinner, StatusBadge } from '../components/ui'
import { fmtTime, fmtVersion } from '../constants/format'
import { useAsync } from '../hooks/useAsync'
import { personLabel, usePeople } from '../hooks/usePeople'
import { go, href } from '../hooks/useHashRoute'

/** 单个设计系统：上架信息、版本、导入历史、当前版本的只读预览 */
export function SystemDetailPage({ id }: { id: string }) {
  const sys = useAsync(() => api.system(id), [id])
  const imports = useAsync(() => api.imports(id), [id])
  const comps = useAsync(() => (sys.data?.current ? api.releaseComponents(id) : Promise.resolve([])), [id, sys.data?.current])
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const { byId } = usePeople()
  if (sys.loading && !sys.data) return <Spinner />
  if (sys.error) return <ErrorNote error={sys.error} onRetry={sys.reload} />
  const s = sys.data!
  const needsFix = Object.values(s.draft.needsFix ?? {}).reduce((n, l) => n + l.length, 0)
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <nav className="text-sm text-slate-400" aria-label="位置">
        <a className="hover:text-brand" href={href({ page: 'systems' })}>设计系统管理</a> / <span className="text-slate-600">{s.name}</span>
      </nav>
      <Card className="flex gap-6 p-5">
        <Cover system={s} className="aspect-video w-64 shrink-0 rounded-lg ring-1 ring-slate-200" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold text-slate-900">{s.name}</h1>
            <StatusBadge status={s.status} />
            {s.default && <span className="text-xs text-slate-400">默认</span>}
          </div>
          <p className="text-sm text-slate-500">{s.description || '还没有介绍'}</p>
          <dl className="mt-1 grid grid-cols-[auto_1fr_auto_1fr] gap-x-6 gap-y-1.5 text-sm">
            <dt className="text-slate-400">标识</dt><dd>{s.id}</dd>
            <dt className="text-slate-400">作者</dt><dd>{s.author || '—'}</dd>
            <dt className="text-slate-400">当前版本</dt><dd>{s.releases.length ? `V${fmtVersion(s.releases.find((r) => r.releaseId === s.pointer?.current)?.version) || '—'}` : '未发布'}</dd>
            <dt className="text-slate-400">管理员</dt><dd>{s.admins?.length ? s.admins.map((id) => personLabel(id, byId)).join('、') : '超级管理员'}</dd>
            <dt className="text-slate-400">草稿修订</dt><dd>{s.draft.revision}{needsFix ? ` · ${needsFix} 个待修复` : ''}{s.draft.pending?.length ? ` · ${s.draft.pending.length} 项待确认` : ''}</dd>
            <dt className="text-slate-400">最近导入</dt><dd>{fmtTime(s.lastImport)}</dd>
          </dl>
          <div className="mt-auto flex gap-2 pt-2">
            <Button tone="primary" onClick={() => setEditing(true)}>编辑上架信息</Button>
            <Button onClick={() => go({ page: 'import' })}>再次导入</Button>
            <Button tone="danger" className="ml-auto" onClick={() => setRemoving(true)}>删除</Button>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-[1fr_340px] gap-6">
        <Card>
          <SectionTitle extra={<span className="text-xs text-slate-400">只读；内容在 Octo 里编辑</span>}>当前版本预览</SectionTitle>
          <div className="p-5">
            {!s.current && <p className="text-sm text-slate-400">还没有发布。导入后由管理员在 Octo 的设计系统页检查并发布。</p>}
            {s.current && comps.loading && <Spinner />}
            {comps.error && <ErrorNote error={comps.error} onRetry={comps.reload} />}
            {comps.data && s.current && <ComponentPreview items={comps.data} />}
          </div>
        </Card>
        <div className="flex flex-col gap-6">
          <Card>
            <SectionTitle>版本</SectionTitle>
            <ol className="flex flex-col divide-y divide-slate-100 px-5">
              {[...s.releases].reverse().slice(0, 8).map((r) => (
                <li key={r.releaseId} className="py-2.5 text-sm">
                  <div className="flex justify-between"><span className="font-medium">V{fmtVersion(r.version)}{r.releaseId === s.pointer?.current ? <span className="ml-2 text-xs font-normal text-emerald-600">当前</span> : null}</span><span className="text-xs text-slate-400">{fmtTime(r.publishedAt)}</span></div>
                  <div className="truncate text-xs text-slate-500">{r.note}{r.publishedBy ? ` · ${r.publishedBy}` : ''}</div>
                </li>
              ))}
              {!s.releases.length && <li className="py-4 text-sm text-slate-400">还没有发布</li>}
            </ol>
          </Card>
          <Card>
            <SectionTitle>导入历史</SectionTitle>
            <ol className="flex flex-col divide-y divide-slate-100 px-5">
              {imports.data && [...imports.data].reverse().map((x) => (
                <li key={x.importId} className="py-2.5 text-sm">
                  <div className="flex justify-between"><span className="font-medium">{x.manifest?.sourceSpec?.name ?? '导入包'}{x.manifest?.sourceSpec?.version ? ` ${x.manifest.sourceSpec.version}` : ''}</span><span className="text-xs text-slate-400">{fmtTime(x.at)}</span></div>
                  <div className="text-xs text-slate-500">
                    {x.by ?? '—'} · {x.errors ?? 0} 个待修复、{x.warnings ?? 0} 个提醒{x.overwrote?.length ? ` · 覆盖 ${x.overwrote.length} 个文件` : ''}
                  </div>
                  {x.manifest?.converter && <div className="text-xs text-slate-400">{x.manifest.converter.name} {x.manifest.converter.version}</div>}
                </li>
              ))}
              {imports.data && !imports.data.length && <li className="py-4 text-sm text-slate-400">没有导入记录（直接从来源导入的不留记录）</li>}
              {imports.loading && <li><Spinner /></li>}
            </ol>
          </Card>
        </div>
      </div>
      {removing && <DeleteSystemModal system={s} onClose={() => setRemoving(false)} onDeleted={() => go({ page: 'systems' })} />}
      {editing && <ListingDrawer system={s} open onClose={() => setEditing(false)} onSaved={sys.reload} />}
    </div>
  )
}
