// 测试用：在启动 ds-server 之前，直接用工具包把设计系统导入数据目录（省去走 /admin-api 导入、指定管理员）。
// 必须在启动之前做：接了 MySQL 时，启动会把磁盘上已有的数据导入空库。
import path from "node:path"
import { pathToFileURL } from "node:url"

const kitLib = path.resolve(import.meta.dir, "../resources/design-system-kit/v2/ds-kit-lib.mjs")
type SeedStore = {
  importPackage: (p: string, o: { confirm: boolean }) => Promise<{ ok: boolean; systemId?: string; id?: string }>
  registry: () => { systems: Record<string, unknown> }
  updateListing: (id: string, patch: { admins?: string[] }) => Promise<unknown>
}

/** 导入 pkg、把 admins 设为这个设计系统的管理员，返回设计系统 id。操作人是平台管理员 E9000。 */
export async function seed(dataDir: string, pkg: string, admins: string[]) {
  const kit = (await import(pathToFileURL(kitLib).href)) as { Store: new (root: string, role: "admin", by: string, opts?: { render?: () => Promise<unknown[]> }) => SeedStore }
  // 12-21：准备数据不做浏览器渲染检查（工具包自己的测试覆盖渲染）。bun 里反复启动 Playwright 浏览器会偶发卡死在 setContent，
  // 同一进程跑完整测试时会把后面的用例卡住；线上后台跑在 node 上不受影响
  const st = new kit.Store(path.join(dataDir, "ds-store"), "admin", "E9000", { render: async () => [] })
  const before = new Set(Object.keys(st.registry().systems))
  const r = await st.importPackage(pkg, { confirm: true })
  if (!r.ok) throw new Error(`导入失败：${JSON.stringify(r).slice(0, 500)}`)
  const id = Object.keys(st.registry().systems).find((x) => !before.has(x)) ?? Object.keys(st.registry().systems)[0]
  await st.updateListing(id, { admins })
  return id
}
