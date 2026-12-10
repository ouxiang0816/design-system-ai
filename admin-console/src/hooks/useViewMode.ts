import { useState } from 'react'

export type ViewMode = 'list' | 'cards'
const KEY = 'ds-admin-systems-view'

/** 设计系统管理的视图：默认列表，切换后记在本机浏览器里 */
export function useViewMode() {
  const [mode, setMode] = useState<ViewMode>(() => {
    try { return localStorage.getItem(KEY) === 'cards' ? 'cards' : 'list' } catch { return 'list' }
  })
  const change = (m: ViewMode) => {
    setMode(m)
    try { localStorage.setItem(KEY, m) } catch { /* 无痕模式等写不进去，只在本次有效 */ }
  }
  return [mode, change] as const
}
