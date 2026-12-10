import { avatarFallback, avatarUrl } from '@ds-web/shared/avatar'

const DEFAULT_AVATAR = `${import.meta.env.BASE_URL}favicon.svg`

/** 按工号显示 w3 头像；加载失败换默认图 */
export function Avatar({ employeeId, className = 'size-7' }: { employeeId: string; className?: string }) {
  return <img src={avatarUrl(employeeId)} onError={avatarFallback(DEFAULT_AVATAR)} alt="" className={`shrink-0 rounded-full bg-slate-100 object-cover ${className}`} />
}
