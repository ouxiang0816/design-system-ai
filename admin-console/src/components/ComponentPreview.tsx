import { useMemo, useState } from 'react'
import { Modal } from './ui'

export type PreviewItem = { id: string; name: string; enName: string; group: string; summary: string; status?: string; url: string | null }

/** 只读预览：按分类列出组件，点开看组件的全部组合（工具包生成的预览页） */
export function ComponentPreview({ items }: { items: PreviewItem[] }) {
  const [open, setOpen] = useState<PreviewItem | null>(null)
  const [q, setQ] = useState('')
  const groups = useMemo(() => {
    const list = items.filter((x) => !q || `${x.name} ${x.enName} ${x.id}`.toLowerCase().includes(q.toLowerCase()))
    const m = new Map<string, PreviewItem[]>()
    for (const x of list) m.set(x.group, [...(m.get(x.group) ?? []), x])
    return [...m]
  }, [items, q])
  return (
    <div className="flex flex-col gap-4">
      <input className="h-9 w-64 rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-brand" placeholder="搜索组件" value={q} onChange={(e) => setQ(e.target.value)} aria-label="搜索组件" />
      {groups.map(([g, list]) => (
        <div key={g}>
          <div className="mb-2 text-xs font-medium text-slate-400">{g} · {list.length}</div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2">
            {list.map((x) => (
              <button
                key={x.id}
                type="button"
                disabled={!x.url}
                onClick={() => setOpen(x)}
                className="flex flex-col items-start gap-0.5 rounded-lg bg-white px-3 py-2.5 text-left ring-1 ring-slate-200 hover:ring-brand/50 disabled:opacity-50"
              >
                <span className="flex w-full items-center justify-between text-sm font-medium text-slate-800">
                  {x.name} <span className="font-normal text-slate-400">{x.enName}</span>
                </span>
                <span className="line-clamp-1 text-xs text-slate-400">{x.status === 'deprecated' ? '已停用 · ' : ''}{x.summary || '—'}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      {!groups.length && <p className="text-sm text-slate-400">没有匹配的组件</p>}
      <Modal title={open ? `${open.name} ${open.enName}` : ''} open={!!open} onClose={() => setOpen(null)} wide>
        {open?.url && <iframe title={`${open.name} 预览`} src={open.url} className="h-[65vh] w-full rounded-lg ring-1 ring-slate-200" sandbox="allow-scripts" />}
      </Modal>
    </div>
  )
}
