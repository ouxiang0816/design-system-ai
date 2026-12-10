import { useEffect, useState } from 'react'

export type Route = { page: 'systems' } | { page: 'system'; id: string } | { page: 'import' } | { page: 'people' } | { page: 'oplog' }

const parse = (hash: string): Route => {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] === 'import') return { page: 'import' }
  if (parts[0] === 'people') return { page: 'people' }
  if (parts[0] === 'oplog') return { page: 'oplog' }
  if (parts[0] === 'systems' && parts[1]) return { page: 'system', id: parts[1] }
  return { page: 'systems' }
}

export const href = (r: Route) => (r.page === 'system' ? `#/systems/${encodeURIComponent(r.id)}` : `#/${r.page}`)
export const go = (r: Route) => {
  location.hash = href(r)
}

/** 极简 hash 路由：后台只有几个页面，不引入路由库 */
export function useHashRoute() {
  const [route, setRoute] = useState(() => parse(location.hash))
  useEffect(() => {
    const on = () => setRoute(parse(location.hash))
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}
