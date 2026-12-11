import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import { inputCls } from '../constants/format'
import { useToast } from '../hooks/toastContext'
import type { Person } from '../types/api'
import { searchPeople, type PersonSearchResult } from '../utils/userSearch'
import { Avatar } from './Avatar'
import { Button, Field, Modal } from './ui'

const MAX_SHOWN = 10
const MIN_CHARS = 2
const DEBOUNCE_MS = 400

/**
 * 新增人员：输入姓名或工号搜索人员，从结果里选一个（姓名、工号都来自搜索结果，不能手填）。
 * 编辑人员：只改姓名；工号登记后不能改，填错了删掉重加。
 */
export function PersonModal({ person, onClose, onSaved }: { person: Person | null; onClose: () => void; onSaved: () => void }) {
  return person ? <EditPerson person={person} onClose={onClose} onSaved={onSaved} /> : <AddPerson onClose={onClose} onSaved={onSaved} />
}

function EditPerson({ person, onClose, onSaved }: { person: Person; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [name, setName] = useState(person.name)
  const [saving, setSaving] = useState(false)

  const save = async () => {
    if (!name.trim()) return toast('请填写姓名', 'error')
    setSaving(true)
    try {
      await api.renamePerson(person.employeeId, name.trim())
      toast('已保存')
      onSaved()
      onClose()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title="编辑人员"
      open
      onClose={onClose}
      footer={<><Button onClick={onClose}>取消</Button><Button tone="primary" disabled={saving} onClick={save}>{saving ? '保存中…' : '保存'}</Button></>}
    >
      <form className="flex flex-col gap-4 py-1" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field label="姓名">
          <input className={inputCls} value={name} maxLength={32} autoFocus placeholder="如：张三" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="工号" hint="工号不能修改；填错了请删除后重新添加">
          <div className="flex items-center gap-3">
            <input className={`${inputCls} flex-1 font-mono disabled:bg-slate-50 disabled:text-slate-500`} value={person.employeeId} disabled />
            <Avatar key={person.employeeId} employeeId={person.employeeId} className="size-9" />
          </div>
        </Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  )
}

type SearchState = { status: 'idle' } | { status: 'loading' } | { status: 'error' } | { status: 'done'; results: PersonSearchResult[] }

function AddPerson({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState<SearchState>({ status: 'idle' })
  const [active, setActive] = useState(-1)
  const [picked, setPicked] = useState<PersonSearchResult | null>(null)
  const [saving, setSaving] = useState(false)
  const [retry, setRetry] = useState(0)
  const seq = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const kw = text.trim()

  // 防抖查询；关键字变了就废弃旧请求（序号比对 + abort，防止慢的旧结果覆盖新的）
  useEffect(() => {
    const my = ++seq.current
    if (picked || kw.length < MIN_CHARS) { setSearch({ status: 'idle' }); return }
    setSearch({ status: 'loading' })
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      searchPeople(kw, ctrl.signal).then(
        (results) => { if (my === seq.current) { setSearch({ status: 'done', results }); setActive(-1) } },
        () => { if (my === seq.current) setSearch({ status: 'error' }) },
      )
    }, DEBOUNCE_MS)
    return () => { clearTimeout(timer); ctrl.abort() }
  }, [kw, picked, retry])

  const results = search.status === 'done' ? search.results : []
  const shown = results.slice(0, MAX_SHOWN)

  const pick = (p: PersonSearchResult) => {
    setPicked(p)
    setText(p.nickName)
    setOpen(false)
  }
  const reset = () => {
    setPicked(null)
    setText('')
    setActive(-1)
    setTimeout(() => inputRef.current?.focus())
  }

  const save = async () => {
    if (!picked) return toast('请先搜索并选中一个人', 'error')
    setSaving(true)
    try {
      // dept / deptCode 这一期只展示，不提交
      await api.addPerson({ employeeId: picked.account, name: picked.nickName })
      toast(`已添加 ${picked.nickName}`)
      onSaved()
      onClose()
    } catch (e) {
      const err = e as Error & { status?: number }
      toast(err.status === 409 ? `工号 ${picked.account} 已经在名单里` : err.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const hint = (msg: ReactNode) => <li className="px-3 py-2 text-xs text-slate-400">{msg}</li>

  return (
    <Modal
      title="新增人员"
      open
      onClose={onClose}
      footer={<><Button onClick={onClose}>取消</Button><Button tone="primary" disabled={saving || !picked} onClick={save}>{saving ? '保存中…' : '保存'}</Button></>}
    >
      <div className="flex flex-col gap-4 py-1">
        <Field label="人员" hint={picked ? undefined : `输入姓名或工号（至少 ${MIN_CHARS} 个字），从搜索结果里选择；姓名和工号都以搜索结果为准`}>
          <div className="relative">
            <input
              ref={inputRef}
              className={`${inputCls} w-full disabled:bg-slate-50 disabled:text-slate-500`}
              value={text}
              autoFocus
              disabled={!!picked}
              placeholder="输入姓名或工号搜索"
              role="combobox"
              aria-expanded={open && !picked}
              aria-autocomplete="list"
              aria-label="搜索人员"
              onChange={(e) => { setText(e.target.value); setOpen(true) }}
              onFocus={() => setOpen(true)}
              onBlur={() => setTimeout(() => setOpen(false), 150)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); if (shown.length) setActive((i) => (i + 1) % shown.length) }
                else if (e.key === 'ArrowUp') { e.preventDefault(); if (shown.length) setActive((i) => (i <= 0 ? shown.length - 1 : i - 1)) }
                else if (e.key === 'Enter') { e.preventDefault(); const p = shown[active >= 0 ? active : 0]; if (p) pick(p) }
                else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false) }
              }}
            />
            {open && !picked && kw.length >= MIN_CHARS && (
              <ul role="listbox" className="mt-1 max-h-80 overflow-auto rounded-lg bg-white py-1 shadow-lg ring-1 ring-slate-200">
                {search.status === 'loading' && hint('搜索中…')}
                {search.status === 'error' && hint(<>搜索服务不可用，<button type="button" className="text-brand hover:underline" onMouseDown={(e) => e.preventDefault()} onClick={() => setRetry((n) => n + 1)}>重试</button></>)}
                {search.status === 'done' && !shown.length && hint('没有匹配的人，换个关键字试试')}
                {search.status === 'done' && shown.map((p, i) => (
                  <li key={p.account} role="option" aria-selected={i === active}>
                    <button
                      type="button"
                      className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-slate-50 ${i === active ? 'bg-slate-100' : ''}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => pick(p)}
                    >
                      <Avatar employeeId={p.account} className="size-7" />
                      <span className="flex min-w-0 flex-col">
                        <span className="flex items-baseline gap-2">
                          <span className="text-slate-800">{p.nickName}</span>
                          <span className="font-mono text-xs text-slate-400">{p.account}</span>
                        </span>
                        {p.dept.length > 0 && <span className="truncate text-xs text-slate-400">{p.dept.join(' / ')}</span>}
                      </span>
                    </button>
                  </li>
                ))}
                {search.status === 'done' && results.length > MAX_SHOWN && hint(`结果较多（已显示前 ${MAX_SHOWN} 条），输入更精确的关键字缩小范围`)}
              </ul>
            )}
          </div>
        </Field>
        {picked && (
          <div className="flex items-start gap-3 rounded-lg bg-slate-50 px-3 py-3 text-sm">
            <Avatar key={picked.account} employeeId={picked.account} className="size-10" />
            <dl className="grid min-w-0 flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-slate-400">姓名</dt><dd className="text-slate-800">{picked.nickName}</dd>
              <dt className="text-slate-400">工号</dt><dd className="font-mono text-slate-800">{picked.account}</dd>
              {picked.dept.length > 0 && <><dt className="text-slate-400">部门</dt><dd className="text-slate-600">{picked.dept.join(' / ')}</dd></>}
            </dl>
            <button type="button" className="shrink-0 text-xs text-brand hover:underline" onClick={reset}>重新搜索</button>
          </div>
        )}
      </div>
    </Modal>
  )
}
