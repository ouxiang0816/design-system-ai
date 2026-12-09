import { useState } from 'react'
import { inputCls } from '../constants/format'

/** 名字列表输入：回车或逗号添加，点 × 删除 */
export function TagInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState('')
  const add = () => {
    const names = text.split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean)
    if (names.length) onChange([...new Set([...value, ...names])])
    setText('')
  }
  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((v) => (
            <span key={v} className="inline-flex h-7 items-center gap-1 rounded-full bg-slate-100 pr-1 pl-3 text-[13px] text-slate-700">
              {v}
              <button type="button" aria-label={`移除 ${v}`} className="rounded-full px-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600" onClick={() => onChange(value.filter((x) => x !== v))}>×</button>
            </span>
          ))}
        </div>
      )}
      <input
        className={inputCls}
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',' || e.key === '，') { e.preventDefault(); add() }
        }}
      />
    </div>
  )
}
