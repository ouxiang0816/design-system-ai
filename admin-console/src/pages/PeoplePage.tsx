import { useState } from 'react'
import { api } from '../api/client'
import { Avatar } from '../components/Avatar'
import { PersonModal } from '../components/PersonModal'
import { Button, Card, Empty, ErrorNote, Modal, Spinner } from '../components/ui'
import { fmtTime } from '../constants/format'
import { useToast } from '../hooks/toastContext'
import { usePeople } from '../hooks/usePeople'
import { href } from '../hooks/useHashRoute'
import type { Person } from '../types/api'

/** 人员管理：姓名 + 工号的名单。指定设计系统管理员时从这里选人 */
export function PeoplePage() {
  const toast = useToast()
  const { data, error, loading, reload } = usePeople()
  const [editing, setEditing] = useState<Person | 'new' | null>(null)
  const [removing, setRemoving] = useState<Person | null>(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const kw = q.trim().toLowerCase()
  const rows = (data ?? []).filter((p) => !kw || p.name.toLowerCase().includes(kw) || p.employeeId.toLowerCase().includes(kw))

  const remove = async (p: Person) => {
    setBusy(true)
    try {
      await api.removePerson(p.employeeId)
      toast(`已删除 ${p.name}`)
      setRemoving(null)
      void reload()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">人员管理</h1>
          <p className="mt-1 text-sm text-slate-500">登记姓名和工号。编辑设计系统的上架信息时，从这份名单里指定管理员。</p>
        </div>
        <Button tone="primary" onClick={() => setEditing('new')}>新增人员</Button>
      </header>

      <Card>
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-5 py-3">
          <input
            className="h-9 w-64 rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
            placeholder="搜索姓名或工号"
            aria-label="搜索姓名或工号"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {data && <span className="text-xs text-slate-400">共 {data.length} 人</span>}
        </div>
        {loading && !data && <div className="px-5"><Spinner /></div>}
        {error && <div className="p-5"><ErrorNote error={error} onRetry={reload} /></div>}
        {data && !data.length && (
          <Empty title="还没有登记人员">点右上角「新增人员」，填姓名和工号。</Empty>
        )}
        {data && data.length > 0 && !rows.length && <Empty title="没有匹配的人员" />}
        {rows.length > 0 && (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-400">
                <th className="px-5 py-2.5 font-normal">姓名</th>
                <th className="px-5 py-2.5 font-normal">工号</th>
                <th className="px-5 py-2.5 font-normal">管理的设计系统</th>
                <th className="px-5 py-2.5 font-normal">添加时间</th>
                <th className="px-5 py-2.5 text-right font-normal">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((p) => (
                <tr key={p.employeeId} className="hover:bg-slate-50/60">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5">
                      <Avatar employeeId={p.employeeId} />
                      <span className="font-medium text-slate-800">{p.name}</span>
                      {p.platformAdmin && <span className="rounded-full bg-brand/10 px-2 py-0.5 text-[11px] text-brand" title="部署配置里指定，可管理所有设计系统和本后台">平台管理员</span>}
                    </div>
                  </td>
                  <td className="px-5 py-3 font-mono text-[13px] text-slate-600">{p.employeeId}</td>
                  <td className="px-5 py-3 text-slate-600">
                    {p.systems?.length
                      ? p.systems.map((s, i) => (
                          <span key={s.id}>
                            {i > 0 && '、'}
                            <a className="hover:text-brand hover:underline" href={href({ page: 'system', id: s.id })}>{s.name}</a>
                          </span>
                        ))
                      : <span className="text-slate-300">—</span>}
                  </td>
                  <td className="px-5 py-3 text-xs text-slate-500">{fmtTime(p.createdAt)}</td>
                  <td className="px-5 py-3">
                    <div className="flex justify-end gap-2">
                      <Button className="h-8 px-3" onClick={() => setEditing(p)}>编辑</Button>
                      <Button className="h-8 px-3" tone="danger" onClick={() => setRemoving(p)}>删除</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {editing && <PersonModal person={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={reload} />}
      {removing && (
        <Modal
          title="删除人员"
          open
          onClose={() => setRemoving(null)}
          footer={<><Button onClick={() => setRemoving(null)}>取消</Button><Button tone="danger" disabled={busy || !!removing.systems?.length} onClick={() => remove(removing)}>{busy ? '删除中…' : '删除'}</Button></>}
        >
          {removing.systems?.length ? (
            <p>
              {removing.name}（{removing.employeeId}）还是「{removing.systems.map((s) => s.name).join('」「')}」的管理员。请先在这些设计系统的「编辑上架信息」里移除，再删除。
            </p>
          ) : (
            <p>从名单里删除 {removing.name}（{removing.employeeId}）？删除后指定管理员时选不到这个人，可以重新添加。</p>
          )}
        </Modal>
      )}
    </div>
  )
}
