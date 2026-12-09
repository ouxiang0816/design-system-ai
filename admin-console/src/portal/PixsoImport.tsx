// 导入 Pixso：Octo 结果页外部动作弹出的页面（?view=pixso-import）。
// 向宿主要当前原型（单文件 HTML）→ 后台转成 Pixso 设计稿，带关联的元素替换成设计组件实例。Pixso 授权每人各自在后台完成。
import { useCallback, useEffect, useState } from "react"
import { ensureUserInfo } from "../utils/user"
import { api, type PixsoImportResult } from "./api"
import { closeInHost, hostResult, postToHost } from "./host"

const TARGET_KEY = "dsm.pixsoTargetUrl"
const STATUS: Record<string, string> = {
  instance: "已替换为组件实例",
  "not-found": "未在设计稿中找到对应图层",
  "no-component": "关联的节点不是组件",
  "import-failed": "组件导入失败",
  "kept-icon-only": "纯图标按钮，组件库没有对应变体，保留原型渲染",
}
const openLink = (url: string, title?: string) => {
  if (!postToHost({ type: "octo:open-side-link", url, title })) window.open(url, "_blank", "noopener")
}

export default function PixsoImport() {
  const [html, setHtml] = useState<string>()
  const [title, setTitle] = useState("")
  const [status, setStatus] = useState<"connected" | "disconnected" | "authorizing" | "">("")
  const [target, setTarget] = useState(() => localStorage.getItem(TARGET_KEY) ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [result, setResult] = useState<PixsoImportResult>()
  const links = html ? (html.match(/data-pixso-node-id=/g) ?? []).length : 0

  const refresh = useCallback(async () => {
    try {
      const s = (await api.pixsoStatus()).status
      setStatus((cur) => (s === "disconnected" && cur === "authorizing" ? cur : s))
      return s
    } catch (e) {
      setError((e as Error).message)
      return ""
    }
  }, [])

  useEffect(() => {
    void (async () => {
      await ensureUserInfo()
      try {
        const r = await hostResult()
        setHtml(r.html)
        setTitle(r.title)
      } catch (e) {
        setError((e as Error).message)
      }
      await refresh()
    })()
  }, [refresh])

  // 等浏览器里授权完成：每 2 秒看一次，最多 5 分钟
  useEffect(() => {
    if (status !== "authorizing") return
    const started = Date.now()
    const t = setInterval(async () => {
      if ((await refresh()) === "connected" || Date.now() - started > 300_000) clearInterval(t)
    }, 2000)
    return () => clearInterval(t)
  }, [status, refresh])

  const connect = async () => {
    setError("")
    try {
      const r = await api.pixsoConnect()
      setStatus("authorizing")
      openLink(r.authorizeUrl, "Pixso 授权")
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const run = async () => {
    if (!html) return
    localStorage.setItem(TARGET_KEY, target.trim())
    setBusy(true)
    setError("")
    setResult(undefined)
    try {
      setResult(await api.pixsoImport(html, target.trim()))
    } catch (e) {
      setError((e as Error).message)
      void refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-screen flex-col p-4 text-[13px] leading-6" style={{ color: "#313945", background: "#fff" }}>
      <div className="flex items-center justify-between">
        <b className="text-[14px]">导入 Pixso 在线设计</b>
        <button type="button" className="text-[#8a909b]" onClick={closeInHost} aria-label="关闭">✕</button>
      </div>
      <p className="mt-1 text-[12px] text-[#7b8390]">
        {html === undefined ? "正在读取当前原型…" : `「${title}」中有 ${links} 个组件带 Pixso 关联，导入后会替换为对应的设计组件实例。`}
      </p>
      <div className="mt-3 flex items-center gap-2 rounded-lg px-3 py-2 text-[12px]" style={{ background: status === "connected" ? "#eef8f0" : "#f4f7fc", color: status === "connected" ? "#32933c" : "#697386" }}>
        <span className="flex-1">{status === "connected" ? "已连接 Pixso 账号" : status === "authorizing" ? "正在等待浏览器中的授权…" : "尚未连接 Pixso 账号"}</span>
        {status && status !== "connected" && (
          <button type="button" className="rounded-md border px-2 py-0.5" style={{ borderColor: "#dfe3ea" }} onClick={connect}>
            {status === "authorizing" ? "重新打开授权页" : "连接 Pixso"}
          </button>
        )}
      </div>
      <label className="mt-3 block text-[12px] text-[#5d6b80]">
        目标 Pixso 文件链接
        <input className="mt-1 w-full rounded-md border px-2.5 py-1.5 text-[13px] outline-none" style={{ borderColor: "#dfe3ea" }} placeholder="https://pixso.cn/app/design/…" value={target} onChange={(e) => setTarget(e.currentTarget.value)} />
      </label>
      <div className="mt-3 flex justify-end">
        <button type="button" className="rounded-md px-3 py-1.5 text-white disabled:opacity-50" style={{ background: "#0A59F7" }} disabled={busy || !html || !target.trim() || status !== "connected"} onClick={run}>
          {busy ? "导入中…" : "导入"}
        </button>
      </div>
      {error && <p className="mt-2 text-[12px]" style={{ color: "#d64545" }}>{error}</p>}
      {result && (
        <div className="mt-3 min-h-0 flex-1 overflow-auto rounded-lg p-3 text-[12px]" style={{ background: "#f7f8fa" }}>
          {result.steps.map((s, i) => <div key={i}>{s}</div>)}
          <ul className="mt-2">
            {result.results.map((r) => {
              const slot = result.slots.find((s) => s.slot === r.slot)
              return (
                <li key={r.slot}>
                  {slot?.name || slot?.component || r.slot}：{STATUS[r.status] ?? r.status}
                  {r.mainName ? `（${r.mainName}）` : ""}
                  {r.error ? `：${r.error}` : ""}
                </li>
              )
            })}
          </ul>
          <button type="button" className="mt-2 underline" style={{ color: "#0A59F7" }} onClick={() => openLink(result.fileUrl, "Pixso")}>在 Pixso 中打开</button>
        </div>
      )}
    </div>
  )
}
