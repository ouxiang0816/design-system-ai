// 设计系统页（独立网页）：卡片列表 + 详情（详情是后台出的设计系统网站，编辑 / 关联 / 发布都在网站里）。
// 浏览器里可以直接打开（只读）；在 Octo 里以 iframe 嵌入，和宿主用 postMessage 通信（身份握手、用 Agent 编辑、读写本机草稿）。
// 界面照搬原来 Octo 里的设计系统页（packages/app/octoapp/pages/design-system），用户看不出区别。
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { avatarFallback, avatarUrl, ensureUserInfo, subscribeUserInfo } from "../utils/user"
import { api, ApiError, coverUrl, siteUrl, type DsItem } from "./api"
import { embedded, hostWorkspace, postToHost } from "./host"
import { createDraftSync, type DraftSync } from "./local-draft"

const BRAND = "#0A59F7"
const DEFAULT_AVATAR = `${import.meta.env.BASE_URL}ds-assets/avatar-author.png`
// 编辑会话用 Octo 现有的 octo_make Agent，再加管理 Skill design-system-admin（由 Octo 按远端 Skill 列表自动安装）
const ADMIN_AGENT = "octo_make"
const ADMIN_SKILL = "design-system-admin"

/** 版本号按 1.0、1.1、1.2 显示：末位是 0 时省略 */
const shortVersion = (v: string) => String(v).replace(/^(\d+\.\d+)\.0$/, "$1")

function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  )
}

function Card({ item, onOpen }: { item: DsItem; onOpen: (item: DsItem) => void }) {
  const status = !item.managed ? undefined : item.dirty ? "有未发布的修改" : item.version ? `V${shortVersion(item.version)}` : "尚未发布"
  const first = item.authors?.[0]
  return (
    <button type="button" className="group flex min-w-0 cursor-pointer flex-col text-left" onClick={() => onOpen(item)} title={item.description ? `${item.name}：${item.description}` : item.name}>
      <div className="relative w-full overflow-hidden rounded-2xl" style={{ aspectRatio: "433 / 266", background: "#eef3ff" }}>
        <img src={coverUrl(item)} alt="" className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        {item.isDefault && (
          <span className="absolute top-3 left-3 rounded-md px-2 py-0.5 text-[13px] font-medium text-white" style={{ background: BRAND }}>默认</span>
        )}
        {status && (
          <span className="absolute top-3 right-3 rounded-full px-2.5 py-0.5 text-[12px]" style={{ background: item.dirty ? "#FFF4E5" : "rgba(255,255,255,.9)", color: item.dirty ? "#B9660B" : "#4B5563" }}>
            {status}
          </span>
        )}
      </div>
      <div className="mt-4 truncate text-[16px] leading-6 font-medium" style={{ color: "#191919" }}>{item.name}</div>
      <div className="mt-2 flex items-center gap-2 text-[14px] leading-5" style={{ color: "#777777" }}>
        <img src={first ? avatarUrl(first.employeeId) : DEFAULT_AVATAR} onError={avatarFallback(DEFAULT_AVATAR)} alt="" className="h-4 w-4 rounded-full object-cover" />
        <span className="truncate" title={item.authors?.map((a) => a.name).join("、")}>
          {item.authors?.length ? `${item.authors[0].name}${item.authors.length > 1 ? ` 等 ${item.authors.length} 人` : ""}` : item.author || "—"}
        </span>
      </div>
    </button>
  )
}

/**
 * 详情：设计系统网站。管理员在 Octo 里打开时用本机草稿（可编辑，见 local-draft.ts）；
 * 浏览器直接打开、不是管理员、或宿主不支持本机草稿时看发布内容（只读）。
 */
function Detail({ item }: { item: DsItem }) {
  const [mode, setMode] = useState<"loading" | "local" | "readonly">("loading")
  const [error, setError] = useState("")
  const [frameKey, setFrameKey] = useState(0)
  const sync = useRef<DraftSync>(undefined)

  useEffect(() => {
    let alive = true
    let poll: ReturnType<typeof setInterval> | undefined
    const fail = (what: string) => (e: unknown) => alive && setError(`${what}：${e instanceof Error ? e.message : String(e)}`)
    void (async () => {
      const ws = item.canManage ? await hostWorkspace(item.id) : null
      if (!alive) return
      if (!ws) return setMode("readonly")
      const s = createDraftSync(item.id, ws, api, () => alive && setFrameKey((k) => k + 1))
      try {
        await s.open()
      } catch (e) {
        fail("准备本机草稿失败，先以只读方式打开")(e)
        return alive && setMode("readonly")
      }
      if (!alive) return
      sync.current = s
      setMode("local")
      // Agent 在本机改了草稿：几秒内同步到网站
      poll = setInterval(() => {
        if (document.visibilityState === "visible") s.poll().then(() => alive && setError(""), fail("同步本机草稿失败"))
      }, 3000)
    })()
    const onMessage = (event: MessageEvent) => {
      const d = event.data as { type?: string; id?: string }
      if (d?.id !== item.id || !sync.current) return
      if (d.type === "dsm:draft-changed") sync.current.pullBack().catch(fail("修改没能写回本机草稿，请重试"))
      if (d.type === "dsm:published") sync.current.published().catch(fail("发布成功，但本机草稿没能更新"))
    }
    window.addEventListener("message", onMessage)
    return () => {
      alive = false
      clearInterval(poll)
      window.removeEventListener("message", onMessage)
      sync.current = undefined
    }
  }, [item.id, item.canManage])

  if (mode === "loading")
    return <div className="flex h-screen w-full items-center justify-center text-[14px]" style={{ color: "#777777", background: "#fff" }}>正在准备本机草稿…</div>
  return (
    <div className="relative h-screen w-full">
      {error && (
        <div className="absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-lg px-4 py-2 text-[13px] shadow" style={{ background: "#FFF4E5", color: "#B9660B" }} role="alert">
          {error}
        </div>
      )}
      <iframe key={frameKey} src={siteUrl(item, { local: mode === "local" })} title={item.name} className="block h-screen w-full border-0" style={{ background: "#fff" }} />
    </div>
  )
}

type Load = { state: "loading" } | { state: "ok"; items: DsItem[] } | { state: "error"; message: string }

export default function PortalApp() {
  const [load, setLoad] = useState<Load>({ state: "loading" })
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState<DsItem>()
  const [notice, setNotice] = useState("")
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const toast = useCallback((text: string) => {
    setNotice(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setNotice(""), 3200)
  }, [])

  const refetch = useCallback(async () => {
    try {
      // 在 Octo 里刷新或深链直进时，身份可能晚于页面逻辑到达：先等一次握手
      await ensureUserInfo()
      setLoad({ state: "ok", items: await api.list() })
    } catch (e) {
      const err = e as ApiError
      // 浏览器直接打开、没登录：后台配置了单点登录页时跳去登录（在 Octo 里由宿主负责身份，不跳）
      if (err.status === 401 && err.loginUrl && !embedded()) {
        location.assign(err.loginUrl.replaceAll("{return}", encodeURIComponent(location.href)))
        return
      }
      setLoad({ state: "error", message: err.message })
    }
  }, [])

  useEffect(() => {
    void refetch()
    // 宿主推来新身份（换人、刷新令牌）：重新读列表，权限可能变了
    return subscribeUserInfo(() => void refetch())
  }, [refetch])

  // 设计系统网站发来的消息：返回列表、用 Agent 编辑
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; id?: string; name?: string }
      if (data?.type === "dsm:agent-edit" && data.id) {
        if (!open?.canManage) { toast("你不是这个设计系统的管理员，不能编辑"); return }
        const sent = postToHost({
          type: "octo:open-agent-session",
          agent: ADMIN_AGENT,
          skill: ADMIN_SKILL,
          key: `design-system:${data.id}`,
          title: `编辑设计系统：${data.name ?? data.id}`,
          // 会话右侧打开本机草稿的网站预览（in=session：不显示返回列表和「用 Agent 编辑」），Agent 校验提交后网站自己刷新
          preview: { url: `${new URL(siteUrl(open, { local: true }), location.href).href}&in=session`, title: `${open.name}（草稿预览）`, pinned: true },
          prompt: `我要修改设计系统「${data.name ?? data.id}」（id：${data.id}）。请先拉取本机草稿，告诉我现在的状态（是否有未发布的改动、基于哪个版本），然后问我要改什么。`,
          // 会话里的规范下拉固定选中这个设计系统并置灰（编辑会话不能切换规范）
          lockedSkill: open.skillName ?? `design-system-${data.id}`,
          // 字段名不用 designSystem：那是 Make 下拉记录「选中规范」用的，混用会串
          metadata: { editingDesignSystem: data.id, editingDesignSystemName: data.name ?? data.id },
        })
        if (!sent) toast("用 Agent 编辑需要在 Octo 客户端里使用")
        return
      }
      // 网站要打开外部页面（如 Pixso 授权页）：在 Octo 里交给宿主打开，浏览器里开新窗口
      if (data?.type === "dsm:open-link") {
        const url = (event.data as { url?: string }).url ?? ""
        if (!/^https?:\/\//.test(url)) return
        if (!postToHost({ type: "octo:open-side-link", url, title: "Pixso 授权" })) window.open(url, "_blank", "noopener")
        return
      }
      if (data?.type !== "dsm:back") return
      setOpen(undefined)
      void refetch()
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [open, refetch, toast])

  const shown = useMemo(() => {
    if (load.state !== "ok") return []
    const q = query.trim().toLowerCase()
    return load.items.filter((item) => !q || `${item.name} ${item.author} ${(item.authors ?? []).map((a) => a.name).join(" ")}`.toLowerCase().includes(q))
  }, [load, query])

  const openItem = (item: DsItem) => {
    if (item.managed && item.siteUrl) return setOpen(item)
    toast(`「${item.name}」不是由规范转化 Skill 生成的设计系统，暂不支持在这里查看和管理。`)
  }

  const noticeBar = notice && (
    <div className="fixed top-6 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2 text-[13px] text-white shadow-lg" style={{ background: "#1F2329" }}>{notice}</div>
  )
  if (open) return <>{<Detail item={open} />}{noticeBar}</>

  const grid = { gridTemplateColumns: "repeat(auto-fill, minmax(216px, 1fr))" }
  return (
    <div className="relative min-h-screen w-full overflow-y-auto" style={{ background: "#ffffff" }}>
      <div className="mx-auto w-full max-w-[1680px] px-[85px] pt-[48px] pb-16">
        <div className="flex items-end justify-between gap-6">
          <div className="min-w-0">
            <h1 className="text-[30px] leading-[40px] font-bold" style={{ color: "#191919" }}>设计系统</h1>
            <p className="mt-2 text-[14px] leading-[22px]" style={{ color: "#777777" }}>帮助你规范 Octo Design 在生成界面时所使用的风格、组件与布局</p>
          </div>
          <label className="flex h-[40px] w-[184px] shrink-0 items-center gap-2 rounded-full px-4" style={{ background: "rgba(0,0,0,0.04)", color: "#999" }}>
            <SearchIcon />
            <input value={query} onChange={(e) => setQuery(e.currentTarget.value)} placeholder="搜索设计系统" aria-label="搜索设计系统" className="min-w-0 flex-1 bg-transparent text-[14px] outline-none" style={{ color: "#191919" }} />
          </label>
        </div>

        {load.state === "loading" && (
          <div className="mt-8 grid gap-x-5 gap-y-8" style={grid}>
            {[0, 1, 2].map((i) => <div key={i} className="animate-pulse rounded-2xl" style={{ aspectRatio: "433 / 266", background: "rgba(0,0,0,0.06)" }} />)}
          </div>
        )}
        {load.state === "error" && <p className="mt-16 text-sm" style={{ color: "#D33E36" }}>读取设计系统失败：{load.message}</p>}
        {load.state === "ok" && !shown.length && <p className="mt-16 text-sm" style={{ color: "#777777" }}>{query ? "没有匹配的设计系统" : "暂无数据"}</p>}
        {load.state === "ok" && shown.length > 0 && (
          <div className="mt-8 grid gap-x-5 gap-y-8" style={grid}>
            {shown.map((item) => <Card key={item.id} item={item} onOpen={openItem} />)}
          </div>
        )}
      </div>
      {noticeBar}
    </div>
  )
}
