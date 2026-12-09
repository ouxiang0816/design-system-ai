// 本机草稿同步（12-09 用户定：草稿放在管理员本机，表单编辑和 Agent 编辑改同一份，发布后才对所有人生效）。
// 本机（Octo 工作区 design-system/<id>）是准据；后台工作区是临时副本，供设计系统网站编辑、校验、预览、发布。
//   打开：本机没有草稿 → 从当前发布版本拉一份存到本机；然后把本机草稿上传到后台工作区。
//   网站里改了（dsm:draft-changed）→ 从后台取回、写回本机。
//   本机被 Agent 改了（定时比较摘要）→ 重新上传、刷新网站。
//   发布后（dsm:published）→ 本机草稿换成刚发布的版本。
import type { DraftFiles } from "./api"
import type { HostWorkspace } from "./host"

export type DraftApi = {
  localBase: (id: string) => Promise<{ baseRelease: string | null; hash: string; files: DraftFiles }>
  putLocal: (id: string, files: DraftFiles, baseRelease: string | null) => Promise<{ hash: string; reloaded: boolean; ok: boolean }>
  getLocal: (id: string) => Promise<{ hash: string; baseRelease: string | null; files: DraftFiles }>
}
type Meta = { baseRelease?: string | null; baseHash?: string }

export function createDraftSync(id: string, ws: HostWorkspace, api: DraftApi, onReload: () => void) {
  let last = "" // 本机草稿最近一次和后台一致时的摘要
  let chain: Promise<unknown> = Promise.resolve()
  const serial = <T,>(fn: () => Promise<T>) => {
    const p = chain.then(fn, fn)
    chain = p.catch(() => {})
    return p
  }
  const baseOf = (meta: unknown) => ((meta as Meta | null)?.baseRelease ?? null)

  async function ensureLocal() {
    let snap = await ws.read(id)
    if (!snap) {
      const b = await api.localBase(id)
      await ws.write(id, b.files, { baseRelease: b.baseRelease, baseHash: b.hash, pulledAt: new Date().toISOString() } satisfies Meta & { pulledAt: string })
      snap = await ws.read(id)
      if (!snap) throw new Error("本机草稿写入失败")
    }
    return snap
  }
  async function upload() {
    const snap = await ensureLocal()
    await api.putLocal(id, snap.files, baseOf(snap.meta))
    last = snap.hash
    return snap.hash
  }

  return {
    /** 打开详情前调用：准备本机草稿并上传 */
    open: () => serial(upload),
    /** 网站保存了修改：取回写到本机（保留 meta） */
    pullBack: () =>
      serial(async () => {
        const r = await api.getLocal(id)
        const w = await ws.write(id, r.files)
        last = w.hash
      }),
    /** 网站发布成功：本机草稿换成刚发布的版本 */
    published: () =>
      serial(async () => {
        await ws.remove(id)
        await upload()
        onReload()
      }),
    /** 定时检查：本机被别的途径（Agent）改了或删了 → 重新上传并刷新网站 */
    poll: () =>
      serial(async () => {
        const st = await ws.stat(id)
        if (st && st.hash === last) return false
        await upload()
        onReload()
        return true
      }),
    get hash() {
      return last
    },
  }
}
export type DraftSync = ReturnType<typeof createDraftSync>
