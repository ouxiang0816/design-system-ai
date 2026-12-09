// Who may manage design systems (edit, accept Agent proposals, publish, roll back, run admin tools).
// Milestone 2 has no accounts yet (decision 2026-11-26): the current user is a super admin by default.
// <octo config>/ds-kit/permissions.json { "currentUserIsAdmin": false } turns the current user into a regular member
// (used to verify that members can't manage). When accounts arrive, only canManage() changes: compare the signed-in
// account with registry.systems[id].admins.
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

export const permissionsFile = (storeRoot: string) => path.join(storeRoot, "..", "ds-kit", "permissions.json")

// W13: the back office can name admins per design system (registry.systems[id].admins). Without accounts, they are compared with
// permissions.json "currentUser"; a super admin ("superAdmin": true, the default when no file exists) manages everything.
export function canManage(storeRoot: string, systemId?: string): boolean {
  const f = permissionsFile(storeRoot)
  if (!existsSync(f)) return true
  let p: { currentUserIsAdmin?: boolean; currentUser?: string; superAdmin?: boolean }
  try {
    p = JSON.parse(readFileSync(f, "utf8"))
  } catch {
    return false // a broken permissions file must not grant rights
  }
  if (p.currentUserIsAdmin === false) return false
  if (p.superAdmin !== false || !p.currentUser) return true
  if (!systemId) return false
  try {
    const reg = JSON.parse(readFileSync(path.join(storeRoot, "registry.json"), "utf8")) as { systems?: Record<string, { admins?: string[] }> }
    const admins = reg.systems?.[systemId]?.admins ?? []
    return admins.includes(p.currentUser)
  } catch {
    return false
  }
}

// ---------------------------------------------------------------- server mode（多人、按工号）
// 服务器模式下不读本机 permissions.json：调用方先确认登录身份（工号），再按下面的规则判断。
//   · 平台管理员（platformAdmins）：可以管理所有设计系统，也能用管理后台（导入、上架、停用、指定管理员）。
//   · 设计系统管理员：registry.systems[id].admins 里列出的工号，只能管理这个设计系统。
//   · 其他人：只能浏览和使用已发布版本。
// 默认拒绝：没有工号、registry 读不出来、设计系统不存在、admins 为空，一律不能管理。
export type PlatformAdmins = readonly string[] | ((employeeId: string) => boolean)

const isPlatformAdmin = (admins: PlatformAdmins, employeeId: string) =>
  typeof admins === "function" ? admins(employeeId) : admins.includes(employeeId)

export function canManageUser(storeRoot: string, employeeId: string | undefined | null, systemId: string | undefined, platformAdmins: PlatformAdmins = []): boolean {
  if (!employeeId) return false
  if (isPlatformAdmin(platformAdmins, employeeId)) return true
  if (!systemId) return false
  try {
    const reg = JSON.parse(readFileSync(path.join(storeRoot, "registry.json"), "utf8")) as { systems?: Record<string, { admins?: string[] }> }
    return (reg.systems?.[systemId]?.admins ?? []).includes(employeeId)
  } catch {
    return false
  }
}

/** 平台管理员（服务器模式）：管理后台的导入、上架、停用、指定管理员只给他们。 */
export function isPlatformAdminUser(employeeId: string | undefined | null, platformAdmins: PlatformAdmins = []): boolean {
  return !!employeeId && isPlatformAdmin(platformAdmins, employeeId)
}
