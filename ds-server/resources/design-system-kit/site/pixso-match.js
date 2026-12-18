/* 订阅组件库：库树、组件明细解析、按名称自动匹配（纯函数，不碰页面和网络）。
 * s7_site.py 把它以普通脚本写进网站，挂在 window.PixsoMatch 上给 site.js 用；单测直接执行这个文件取同一个对象。
 *
 * 组件明细（GET /main/rest.root/workspace/pixsoFile/library?fileKey=…）的响应是双重编码：{content:"<JSON 字符串>"}。
 * 里面 components 以 guid 为键；变体有 containing_frame.containingStateGroup（组件集），普通组件没有。 */
(function (root) {
  "use strict"

  /* 噪音条目：以 . 开头的私有组件、TUI-SVG / Text-to-UI Icon 图标，不给选也不参与匹配 */
  const NOISE = (n) => /^\.|^TUI-SVG|^Text-to-UI Icon/.test(String(n || "").trim())

  /* 库树规整：有 fileKey（非空）的节点就是组件库——带 children 也算库，children 不再展开；
     没有 fileKey 的是分组，递归它的 children；不含任何库的分组、既没 fileKey 也没 children 的节点都去掉。
     规整后「有 children 数组 = 分组、没有 = 库」，下面各函数和 site.js 都按这个走。
     没有要改的节点原样返回（同一个对象）：规整过的树再规整一次不变，site.js 靠对象相等认出选中的库。 */
  const isLib = (n) => !!n && (typeof n.fileKey === "string" ? n.fileKey.trim() !== "" : typeof n.fileKey === "number")
  function libTree(tree) {
    const out = []
    for (const n of Array.isArray(tree) ? tree : []) {
      if (!n || typeof n !== "object") continue
      if (isLib(n)) {
        if (!("children" in n)) out.push(n)
        else {
          const { children, ...lib } = n
          out.push(lib)
        }
      } else if (Array.isArray(n.children)) {
        const kids = libTree(n.children)
        if (kids.length) out.push(kids.length === n.children.length && kids.every((k, i) => k === n.children[i]) ? n : { ...n, children: kids })
      }
    }
    return out
  }

  /* 库树摊平：分组（只展示）+ 库（可选）；带上层级和路径 */
  function flatLibs(tree, depth = 0, path = []) {
    if (depth === 0) tree = libTree(tree)
    return (tree || []).flatMap((n) =>
      Array.isArray(n.children) ? [{ group: true, name: n.name, depth }, ...flatLibs(n.children, depth + 1, [...path, n.name])] : [{ ...n, depth, path }],
    )
  }

  /* 库树的所有库（叶子），带路径 */
  const leafOf = (tree, path) =>
    (tree || []).flatMap((n) => (Array.isArray(n.children) ? leafOf(n.children, [...path, n.name]) : [{ ...n, path }]))
  const leaves = (tree, path = []) => leafOf(libTree(tree), path)

  /* 领域 = 库树第一层分组；第一层直接是库的归到「其他」 */
  function domains(tree) {
    const out = [],
      loose = []
    for (const n of libTree(tree)) {
      if (Array.isArray(n.children)) out.push({ name: n.name, children: n.children, count: leafOf(n.children, [n.name]).length })
      else loose.push(n)
    }
    if (loose.length) out.push({ name: "其他", children: loose, count: loose.length })
    return out
  }

  /* 组件明细 → 组件卡片：解两次 JSON，过滤噪音，按跳转锚点分组（组件集按集合，普通组件按自身） */
  function parseLibrary(text) {
    const env = typeof text === "string" ? JSON.parse(text) : text || {}
    const inner = typeof env.content === "string" ? JSON.parse(env.content) : env.content || env
    const comps = inner.components || {},
      by = new Map()
    Object.entries(comps).forEach(([guid, c]) => {
      if (!c) return
      const fr = c.containing_frame || {},
        set = fr.containingStateGroup
      if (NOISE(c.name) || (set && NOISE(set.name))) return
      const anchor = set ? set.nodeId : c.node_id || guid,
        name = set ? String(set.name || "").trim() : String(c.name || "").split("/")[0].trim()
      if (!anchor || !name) return
      if (!by.has(anchor))
        by.set(anchor, { anchor, name, full: set ? set.name : c.name, set: !!set || c.isVariant === true, category: fr.name || "", page: fr.pageName || "", fileKey: c.file_key || inner.file_key, items: [] })
      by.get(anchor).items.push({ id: c.node_id || guid, name: c.name, key: c.component_key, thumb: c.thumbnail_url, w: c.min_node_width, h: c.min_node_height })
    })
    const cards = [...by.values()].sort((a, b) => (a.category || "").localeCompare(b.category || "", "zh") || a.name.localeCompare(b.name, "zh"))
    return { fileKey: inner.file_key, cards }
  }

  /* 名称归一（搜索用）：去首尾空白、连续空白合成一个、不区分大小写 */
  const norm = (s) => String(s == null ? "" : s).trim().replace(/\s+/g, " ").toLowerCase()

  /* 匹配键：在归一的基础上再去掉空格、连字符、下划线（HeaderNavigation = Header Navigation = header-navigation） */
  const key = (s) => norm(s).replace(/[\s_-]+/g, "")

  /* 一个名称的候选匹配键：全名；中英混排（如「按钮 Button」）再加上英文部分 */
  function nameKeys(s) {
    const full = key(s),
      out = full ? [full] : []
    const en = key(String(s == null ? "" : s).replace(/[^\x20-\x7e]+/g, " "))
    if (en && /[a-z]/.test(en) && !out.includes(en)) out.push(en)
    return out
  }

  /* 设计系统组件的候选键：英文名、中文名、「中文 英文」全名，各自再拆英文部分 */
  function localKeys(c) {
    const names = [c.name, c.zh, c.zh && c.name ? `${c.zh} ${c.name}` : ""].filter(Boolean)
    return [...new Set(names.flatMap(nameKeys))]
  }

  /* 库组件的匹配名：普通组件取 name 的 / 前首段，变体取组件集名（parseLibrary 已经算好在 card.name） */
  const cardKey = (card) => key(card.name)

  /**
   * 按名称匹配。
   * local: [{ key, name, zh }]（设计系统组件）；cards: parseLibrary 的 cards；existing: { [key]: 已有 design.pixso 关联 }
   * 返回每个本地组件一行：
   *   status "kept"      已有关联，保留不覆盖（existing 是原关联）
   *   status "matched"   新匹配上（card 是库组件）
   *   status "unmatched" 库里没有同名组件
   * 同名的库组件有多个时取排序后的第一个（组件集优先）。
   */
  function matchComponents(local, cards, existing) {
    const index = new Map()
    const ordered = [...(cards || [])].sort((a, b) => Number(b.set) - Number(a.set))
    for (const card of ordered) {
      const k = cardKey(card)
      if (k && !index.has(k)) index.set(k, card)
    }
    const has = existing || {}
    return (local || []).map((c) => {
      if (has[c.key]) return { key: c.key, status: "kept", existing: has[c.key] }
      const hit = localKeys(c).map((k) => index.get(k)).find(Boolean)
      return hit ? { key: c.key, status: "matched", card: hit } : { key: c.key, status: "unmatched" }
    })
  }

  const api = { NOISE, isLib, libTree, flatLibs, leaves, domains, parseLibrary, norm, key, nameKeys, localKeys, cardKey, matchComponents }
  root.PixsoMatch = api
})(typeof window !== "undefined" ? window : globalThis)
