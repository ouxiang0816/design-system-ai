import { useEffect, useState, type ReactNode } from 'react'
import { getUserInfo, redirectToLogout, subscribeUserInfo, type UserInfo } from '@ds-web/shared/auth'
import { avatarFallback, avatarUrl } from '@ds-web/shared/avatar'
import { href, type Route } from '../hooks/useHashRoute'

const NAV: { label: string; route: Route; match: Route['page'][] }[] = [
  // 导入是设计系统管理里的一个操作（列表页右上角的「导入设计系统」），不单独占一个导航
  { label: '设计系统管理', route: { page: 'systems' }, match: ['systems', 'system', 'import'] },
  { label: '人员管理', route: { page: 'people' }, match: ['people'] },
  { label: '操作记录', route: { page: 'oplog' }, match: ['oplog'] },
]

const DEFAULT_AVATAR = `${import.meta.env.BASE_URL}favicon.svg`

/** 当前登录的人（门户写在 localStorage.userInfo 的身份）+ 退出登录；没有身份时不显示 */
function Me() {
  const [me, setMe] = useState<UserInfo | null>(() => getUserInfo())
  useEffect(() => subscribeUserInfo(setMe), [])
  if (!me) return null
  return (
    <div className="flex items-center gap-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
      <img src={avatarUrl(me.account)} onError={avatarFallback(DEFAULT_AVATAR)} alt="" className="size-6 rounded-full object-cover" />
      <span className="min-w-0 flex-1 truncate" title={me.account}>{me.nickName}</span>
      {import.meta.env.VITE_AUTH === 'true' && <button type="button" onClick={redirectToLogout} className="shrink-0 text-slate-400 hover:text-brand">退出登录</button>}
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
            <div className="text-xs text-slate-400">导入、上架与人员</div>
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
        <p className="mt-auto px-5 py-5 text-xs leading-relaxed text-slate-400">内容（Token、组件、规范）在设计系统页编辑；这里负责导入、上架和人员。</p>
        <Me />
      </aside>
      <main className="min-w-0 flex-1 px-8 py-7">{children}</main>
    </div>
  )
}
