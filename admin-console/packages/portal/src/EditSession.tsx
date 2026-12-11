// 编辑页（?view=edit&id=<设计系统 id>）：在 Octo Design 页编辑会话的右侧打开（12-11 用户定：编辑和发布只在会话里）。
// 编辑期间只碰本机文件，只有点「发布」才和后台通信：
//   打开时：会话工作目录下没有 ds-draft-<id>/ → 下载编辑数据包（来源 + edit.html + preview.html + 本机编辑引擎）放进去；
//   请 Octo 在本机运行引擎（ds-draft-<id>/engine/ds-local.mjs），显示引擎上的 edit.html。
//   Agent 改了 files/、网页里可视化编辑、生成预览都在本机（见 ds-server/src/local-engine.ts）；点「发布」时引擎把整包交给后台。
import { useEffect, useState } from "react"
import { api, ApiError, localEditUrl, serverBase, type DsItem } from "./api"
import { hostWorkspace, waitUserInfo } from "./host"

const Msg = ({ text, tone = "#777777" }: { text: string; tone?: string }) => (
  <div className="flex h-screen w-full items-center justify-center px-8 text-center text-[14px]" style={{ color: tone, background: "#fff" }}>{text}</div>
)

export default function EditSession({ id }: { id: string }) {
  const [item, setItem] = useState<DsItem>()
  const [fatal, setFatal] = useState("")
  const [step, setStep] = useState("正在准备草稿…")
  const [url, setUrl] = useState("")

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        await waitUserInfo()
        const found = (await api.list()).find((x) => x.id === id)
        if (!alive) return
        if (!found || !found.managed) return setFatal("找不到这个设计系统")
        setItem(found)
        if (!found.canManage) return setFatal("你不是这个设计系统的管理员，不能编辑")
        const ws = await hostWorkspace(id)
        if (!alive) return
        if (!ws) return setFatal("编辑页需要在 Octo 的编辑会话里打开")
        // 会话目录里已有草稿（以前编辑过、没发布的改动）就接着用；没有才下载
        const st = await ws.stat(id)
        if (!st) {
          setStep("正在下载设计系统数据…")
          const p = await api.editPackage(id)
          if (!alive) return
          await ws.write(id, p.files, p.meta, p.assets)
        }
        setStep("正在启动本机预览…")
        const s = await ws.serve(id, "engine/ds-local.mjs", ["serve", "--server", serverBase()])
        if (alive) setUrl(localEditUrl(s.url, id))
      } catch (e) {
        if (alive) setFatal(`准备草稿失败：${e instanceof ApiError || e instanceof Error ? e.message : String(e)}`)
      }
    })()
    return () => { alive = false }
  }, [id])

  if (fatal) return <Msg text={fatal} tone="#D33E36" />
  if (!url || !item) return <Msg text={step} />
  return <iframe src={url} title={item.name} className="block h-screen w-full border-0" style={{ background: "#fff" }} />
}
