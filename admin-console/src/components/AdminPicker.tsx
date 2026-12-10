import { useState } from 'react'
import { inputCls } from '../constants/format'
import { href } from '../hooks/useHashRoute'
import type { Person } from '../types/api'
import { Avatar } from './Avatar'

/**
 * 指定管理员：从人员管理的名单里选（按姓名或工号搜索），存的是工号。
 * 以前直接填的、不在名单里的工号照样显示，可以移除。
 */
export function AdminPicker({ value, onChange, people }: { value: string[]; onChange: (v: string[]) => void; people: Person[] | undefined }) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const byId = new Map((people ?? []).map((p) => [p.employeeId, p]))
  const kw = text.trim().toLowerCase()
  const options = (people ?? []).filter((p) => !value.includes(p.employeeId) && (!kw || p.name.toLowerCase().includes(kw) || p.employeeId.toLowerCase().includes(kw))).slice(0, 8)
  const add = (id: string) => {
    onChange([...value, id])
    setText('')
  }

  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((id) => {
            const p = byId.get(id)
            return (
              <span key={id} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-slate-100 pr-1 pl-1 text-[13px] text-slate-700" title={p ? undefined : '不在人员名单里'}>
                <Avatar employeeId={id} className="size-6" />
                {p ? p.name : <span className="text-slate-500">{id}</span>}
                {p && <span className="text-xs text-slate-400">{id}</span>}
                <button type="button" aria-label={`移除 ${p?.name ?? id}`} className="rounded-full px-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600" onClick={() => onChange(value.filter((x) => x !== id))}>×</button>
              </span>
            )
          })}
        </div>
      )}
      <div className="relative">
        <input
          className={`${inputCls} w-full`}
          value={text}
          placeholder={people === undefined ? '正在读取人员名单…' : '搜索姓名或工号'}
          role="combobox"
          aria-expanded={open}
          aria-label="添加管理员"
          onChange={(e) => { setText(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); if (options[0]) add(options[0].employeeId) }
            if (e.key === 'Escape') setOpen(false)
          }}
        />
        {open && people !== undefined && (
          <ul role="listbox" className="absolute top-full right-0 left-0 z-10 mt-1 max-h-72 overflow-auto rounded-lg bg-white py-1 shadow-lg ring-1 ring-slate-200">
            {options.map((p) => (
              <li key={p.employeeId} role="option" aria-selected={false}>
                <button type="button" className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-slate-50" onMouseDown={(e) => e.preventDefault()} onClick={() => add(p.employeeId)}>
                  <Avatar employeeId={p.employeeId} className="size-6" />
                  <span className="text-slate-800">{p.name}</span>
                  <span className="text-xs text-slate-400">{p.employeeId}</span>
                </button>
              </li>
            ))}
            {!options.length && (
              <li className="px-3 py-2 text-xs text-slate-400">
                {people.length ? '名单里没有匹配的人。' : '人员名单还是空的。'}
                <a className="text-brand hover:underline" href={href({ page: 'people' })}>去人员管理添加</a>
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  )
}
