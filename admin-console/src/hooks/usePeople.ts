import { useMemo } from 'react'
import { api } from '../api/client'
import type { Person } from '../types/api'
import { useAsync } from './useAsync'

/** 人员名单 + 工号 → 姓名；名单读不到时只显示工号，不影响页面其他内容 */
export function usePeople() {
  const people = useAsync(api.people, [])
  const byId = useMemo(() => new Map((people.data ?? []).map((p) => [p.employeeId, p])), [people.data])
  return { ...people, byId }
}

/** 管理员显示成「姓名（工号）」；名单里没有的只显示工号 */
export const personLabel = (id: string, byId: Map<string, Person>) => {
  const p = byId.get(id)
  return p ? `${p.name}（${id}）` : id
}
export const adminsLabel = (ids: string[] | undefined, byId: Map<string, Person>) =>
  ids?.length ? ids.map((id) => byId.get(id)?.name ?? id).join('、') : '超级管理员'
