import { useEffect, useState, type ReactNode } from 'react'
import { avatarFallback, avatarUrl, getUserInfo, subscribeUserInfo, type UserInfo } from '../utils/user'
import { href, type Route } from '../hooks/useHashRoute'

const NAV: { label: string; route: Route; match: Route['page'][] }[] = [
  { label: '设计系统', route: { page: 'systems' }, match: ['systems', 'system'] },
  { label: '导入', route: { page: 'import' }, match: ['import'] },
]

const DEFAULT_AVATAR = `${import.meta.env.BASE_URL}favicon.svg`

/** 当前登录的人（门户写的身份）；没有身份时不显示 */
function Me() {
  const [me, setMe] = useState<UserInfo | null>(() => getUserInfo())
  useEffect(() => subscribeUserInfo(setMe), [])
  if (!me) return null
  return (
    <div className="flex items-center gap-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
      <img src={avatarUrl(me.account)} onError={avatarFallback(DEFAULT_AVATAR)} alt="" className="size-6 rounded-full object-cover" />
      <span className="truncate" title={me.account}>{me.nickName}</span>
    </div>
  )
}

export function Layout({ route, children }: { route: Route; children: ReactNode }) {
  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-800">
      <aside className="flex w-56 shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-brand text-sm font-bold text-white">DS</div>
          <div className="leading-tight">
            <div className="text-sm font-semibold text-slate-900">设计系统管理后台</div>
            <div className="text-xs text-slate-400">导入与上架</div>
          </div>
        </div>
        <nav className="flex flex-col gap-1 px-3" aria-label="主导航">
          {NAV.map((n) => {
            const on = n.match.includes(route.page)
            return (
              <a key={n.label} href={href(n.route)} aria-current={on ? 'page' : undefined} className={`rounded-lg px-3 py-2 text-sm ${on ? 'bg-brand/10 font-medium text-brand' : 'text-slate-600 hover:bg-slate-50'}`}>
                {n.label}
              </a>
            )
          })}
        </nav>
        <p className="mt-auto px-5 py-5 text-xs leading-relaxed text-slate-400">内容（Token、组件、规范）在设计系统页编辑；这里只负责导入和上架。</p>
        <Me />
      </aside>
      <main className="min-w-0 flex-1 px-8 py-7">{children}</main>
    </div>
  )
}
