// 编辑页（?view=edit&id=<设计系统 id>）：在 Octo Design 页编辑会话的右侧打开（12-11 用户定：编辑和发布只在会话里）。
// 编辑期间只碰本机文件，只有点「发布」才和后台通信：
//   打开时：会话工作目录下没有 ds-draft-<id>/ → 下载编辑数据包（来源 + edit.html + preview.html + 本机编辑引擎）放进去；
//   请 Octo 在本机运行引擎（ds-draft-<id>/engine/ds-local.mjs），显示引擎上的 edit.html。
//   Agent 改了 files/、网页里可视化编辑、生成预览都在本机（见 ds-server/src/local-engine.ts）；点「发布」时引擎把整包交给后台。
import { useEffect, useRef, useState } from "react"
import { api, ApiError, localEditUrl, serverBase, type DsItem } from "./api"
import { hostWorkspace, postToHost, waitUserInfo } from "./host"
import { installRelay } from "./relay"

const Msg = ({ text, tone = "#777777" }: { text: string; tone?: string }) => (
  <div className="flex h-screen w-full items-center justify-center px-8 text-center text-[14px]" style={{ color: tone, background: "#fff" }}>{text}</div>
)

export default function EditSession({ id }: { id: string }) {
  const [item, setItem] = useState<DsItem>()
  const [fatal, setFatal] = useState("")
  const [step, setStep] = useState("正在准备草稿…")
  const [url, setUrl] = useState("")
  const frame = useRef<HTMLIFrameElement>(null)

  // 编辑页（iframe）发来的消息：组件库请求的中继（见 relay.ts）；打开外部页面（如 Pixso 授权页）交给 Octo 打开
  useEffect(() => installRelay(() => frame.current), [])
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string }
      if (data?.type !== "dsm:open-link" || event.source !== frame.current?.contentWindow) return
      const link = data.url ?? ""
      if (!/^https?:\/\//.test(link)) return
      if (!postToHost({ type: "octo:open-side-link", url: link, title: "Pixso 授权" })) window.open(link, "_blank", "noopener")
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [])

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
        // 会话目录里已有草稿（以前编辑过、没发布的改动）就接着用；没有才整包写入。
        // 已有草稿时只看站点外壳（编辑页、本机引擎）是不是旧的：旧了就只换外壳，files/ 里的草稿、meta 里的起点都不动
        const st = await ws.stat(id)
        setStep(st ? "正在检查编辑页版本…" : "正在下载设计系统数据…")
        const p = await api.editPackage(id)
        if (!alive) return
        if (!st) await ws.write(id, p.files, p.meta, p.assets)
        else {
          const old = (st.meta && typeof st.meta === "object" ? st.meta : {}) as Record<string, unknown>
          if (old.shell !== p.meta.shell) {
            setStep("正在更新编辑页…")
            const snap = await ws.read(id)
            if (!alive) return
            if (snap) await ws.write(id, snap.files, { ...old, shell: p.meta.shell }, p.assets)
          }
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
  return <iframe ref={frame} src={url} title={item.name} className="block h-screen w-full border-0" style={{ background: "#fff" }} />
}
