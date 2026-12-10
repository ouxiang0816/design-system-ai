import { useState } from 'react'
import { ISSUE_HINT } from '../constants/labels'
import type { Issue } from '../types/api'

/** 检查问题列表：按文件分组，默认显示前 8 条 */
export function IssueList({ issues, tone, empty }: { issues: Issue[]; tone: 'error' | 'warning'; empty: string }) {
  const [all, setAll] = useState(false)
  if (!issues.length) return <p className="text-sm text-slate-400">{empty}</p>
  const shown = all ? issues : issues.slice(0, 8)
  return (
    <div className="flex flex-col gap-1.5">
      {shown.map((i, n) => (
        <div key={n} className={`rounded-lg px-3 py-2 text-[13px] ${tone === 'error' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-800'}`}>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <code className="text-[12px] opacity-70">{i.code}</code>
            <span>{i.message}</span>
          </div>
          {(i.file || i.hint || ISSUE_HINT[i.code]) && (
            <div className="mt-0.5 text-xs opacity-70">
              {i.file && <span>{i.file}{i.path ? ` ${i.path}` : ''}</span>}
              {(i.hint || ISSUE_HINT[i.code]) && <span>{i.file ? ' · ' : ''}{i.hint || ISSUE_HINT[i.code]}</span>}
            </div>
          )}
        </div>
      ))}
      {issues.length > 8 && (
        <button type="button" className="self-start text-xs text-brand hover:underline" onClick={() => setAll(!all)}>
          {all ? '收起' : `展开全部 ${issues.length} 条`}
        </button>
      )}
    </div>
  )
}
