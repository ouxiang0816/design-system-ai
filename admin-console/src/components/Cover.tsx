import { useState } from 'react'
import { urls } from '../api/client'
import type { SystemSummary } from '../types/api'

/** 封面图；没有封面时用名称首字生成占位 */
export function Cover({ system, className = '', small }: { system: Pick<SystemSummary, 'id' | 'name' | 'cover' | 'updatedAt'>; className?: string; small?: boolean }) {
  const [broken, setBroken] = useState(false)
  if (system.cover && !broken)
    return <img src={urls.cover(system.id, system.updatedAt)} alt={`${system.name} 封面`} onError={() => setBroken(true)} className={`object-cover ${className}`} />
  return (
    <div className={`flex items-center justify-center bg-gradient-to-br from-brand/10 to-brand/25 ${className}`} aria-label={`${system.name}（无封面）`}>
      <span className={`font-semibold text-brand/70 ${small ? 'text-sm' : 'text-3xl'}`}>{system.name.slice(0, 1)}</span>
    </div>
  )
}
