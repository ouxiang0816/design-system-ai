// Self-contained preview pages (site/…/<中文名>-<英文名>.html): every combination + a switch bar.
// Open "#type=primary&size=medium&state=hover" to show one combination.
// The parent page can also switch combinations with postMessage({ dsShow: "<key>" }) (pending-change previews hide the bar).
import type { Component, Pattern, Source } from "./types.ts"
import { escapeHtml } from "./tpl.ts"
import { identitiesOf, keyframesCss, renderCombos, rulesCss } from "./render.ts"
import { renderPattern } from "./pattern.ts"
import { tokensCss } from "./tokens.ts"

// 宽组件、整页骨架按原尺寸显示，超出时可以滚动（触控板、Shift+滚轮），但不显示滚动条
const NO_SCROLLBAR = "html,body{scrollbar-width:none}html::-webkit-scrollbar,body::-webkit-scrollbar{display:none}"

// 预览页的框架是网站的，设计系统只是放进来的数据：设计系统样式里对整页的设置（全局重置、html / body 的边距、底色、高度、滚动）
// 不能改变预览格本身。框架拥有的这几项用 !important 固定；框架自己的界面（切换条）放在 shadow DOM 里，外观写在 shadow 内部的元素上
// （写在宿主元素上会被页面里的 *{padding:0;border:0} 这类规则覆盖，见转化 Skill 失败案例 11）
const FRAME = "html,body{margin:0!important;padding:0!important;border:0!important;background:#fff!important;min-height:0!important;height:auto!important;overflow:auto!important}"

const pageCss = (src: Source, extra: string) =>
  [tokensCss(src.tokens!, src.system?.themes), ...(src.vendoredCss ? [src.vendoredCss] : []), rulesCss(src.styles?.rules ?? []) + keyframesCss(src.styles?.keyframes), extra].map((c) => `<style>${c}</style>`).join("\n")

/** The switch bar lives in a shadow root so design-system styles never touch it. */
const SWITCHER = `<script>
(() => {
  const data = JSON.parse(document.getElementById("ds-preview-data").textContent)
  const host = document.getElementById("ds-switch"), shadow = host.attachShadow({ mode: "open" })
  const stage = document.getElementById("ds-stage")
  // 和网站一致：标签 --text-2，下拉 1px --border-1 圆角 6px，聚焦品牌色
  shadow.innerHTML = '<style>:host{all:initial;display:block}:host([hidden]){display:none}.bar{display:block;box-sizing:border-box;margin:0;font:13px/1.6 "HarmonyOS Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif;color:rgba(0,0,0,.6);text-align:left;padding:10px 16px;border-bottom:1px solid rgba(0,0,0,.1)}label{display:inline-flex;align-items:center;gap:8px;margin-right:20px}select{appearance:none;-webkit-appearance:none;font:inherit;color:rgba(0,0,0,.9);height:28px;padding:0 26px 0 10px;border:1px solid rgba(0,0,0,.1);border-radius:6px;background:#fff url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2710%27 height=%276%27%3E%3Cpath d=%27M1 1l4 4 4-4%27 fill=%27none%27 stroke=%27rgba(0,0,0,.4)%27 stroke-width=%271.4%27/%3E%3C/svg%3E") no-repeat right 9px center;cursor:pointer;outline:0}select:hover{border-color:rgba(0,0,0,.2)}select:focus{border-color:#0A59F7}</style><div class="bar"></div>'
  const root = shadow.querySelector(".bar")
  const sel = {}
  for (const axis of data.axes) {
    const l = document.createElement("label"); l.textContent = axis.label
    const s = document.createElement("select")
    for (const v of axis.values) { const o = document.createElement("option"); o.value = v.value; o.textContent = v.label; s.append(o) }
    s.onchange = () => show(nearest(axis.key, s.value)); l.append(s); root.append(l); sel[axis.key] = s
  }
  if (data.bare) host.hidden = true
  const current = () => data.axes.map((a) => a.key + "=" + sel[a.key].value).join("&")
  // 只列出真有组合的取值（外观和默认一样、被源规范或转化去掉的组合不列），否则选了没有反应。
  // 变体：只要有组合用到就列；状态（最后一轴）：当前变体下有组合才列
  const parse = (key) => Object.fromEntries(key.split("&").map((kv) => kv.split("=")))
  const keys = Object.keys(data.combos).map((k) => [k, parse(k)])
  const def = parse(data.default)
  const refresh = () => {
    const last = data.axes[data.axes.length - 1].key
    for (const a of data.axes) for (const o of sel[a.key].options) {
      const ok = a.key === last ? !!data.combos[current().replace(new RegExp("(^|&)" + a.key + "=[^&]*"), "$1" + a.key + "=" + o.value)] : keys.some(([, w]) => w[a.key] === o.value)
      o.hidden = o.disabled = !ok
    }
  }
  // 改了某一轴：其他轴尽量保持当前值；当前组合不存在时，选这个取值下和当前选择最接近（其次和默认最接近）的组合
  const nearest = (k, v) => {
    const cur = parse(current()); let best = null, score = -1
    for (const [key, w] of keys) {
      if (w[k] !== v) continue
      const sc = data.axes.reduce((n, a) => n + (w[a.key] === cur[a.key] ? 2 : 0) + (w[a.key] === def[a.key] ? 1 : 0), 0)
      if (sc > score) { best = key; score = sc }
    }
    return best ?? data.default
  }
  const show = (key) => {
    const c = data.combos[key] ? key : data.default
    for (const kv of c.split("&")) { const [k, v] = kv.split("="); if (sel[k]) sel[k].value = v }
    stage.innerHTML = data.combos[c]
    refresh()
    // an isolated (sandboxed) frame has an opaque origin where replaceState throws; the hash is only a convenience
    if (location.hash.slice(1) !== c) try { history.replaceState(null, "", "#" + c) } catch (e) {}
  }
  // 预览格契约的检查接口（src/core/frameCheck.ts；转化 Skill 的预览格运行时提供同样的接口）
  window.dsPreview = {
    axes: () => data.axes.map((a, i) => ({ key: a.key, label: a.label, state: i === data.axes.length - 1, options: [...sel[a.key].options].filter((o) => !o.hidden).map((o) => ({ value: o.value, label: o.textContent })) })),
    current: () => parse(current()),
    pick: (k, v) => show(nearest(k, String(v))),
    combos: () => Object.keys(data.combos),
    frame: { bar: host, stage },
  }
  addEventListener("hashchange", () => show(decodeURIComponent(location.hash.slice(1))))
  addEventListener("message", (e) => { if (e.data && typeof e.data.dsShow === "string") show(e.data.dsShow) })
  // the detail page sizes its iframe from this message (works under file:// too)
  const report = () => parent !== window && parent.postMessage({ pvHeight: document.documentElement.scrollHeight }, "*")
  new ResizeObserver(report).observe(document.body)
  show(decodeURIComponent(location.hash.slice(1)) || data.default)
})()
</script>`

export function componentPreviewHtml(c: Component, src: Source, opts: { bare?: boolean } = {}): string {
  const list = renderCombos(c, { attrs: true, identities: identitiesOf(src.components.map((x) => x.data)) })
  const def = list.find((x) => c.props.every((p) => x.when[p.key] === p.default) && x.when[c.states.key] === c.states.default) ?? list[0]
  const data = {
    axes: [...c.props.map((p) => ({ key: p.key, label: p.label, values: p.values })), { key: c.states.key, label: c.states.label, values: c.states.values }],
    default: def.key,
    combos: Object.fromEntries(list.map((x) => [x.key, x.html])),
    ...(opts.bare ? { bare: true } : {}),
  }
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(c.name)} ${escapeHtml(c.enName)}</title>
${pageCss(src, rulesCss(c.styles.rules))}
<style>[hidden]{display:none!important}${FRAME}#ds-stage{display:block;margin:0;border:0;background:transparent;padding:24px;min-height:120px}${NO_SCROLLBAR}</style>
</head><body>
<div id="ds-switch" style="all:initial;display:block"></div>
<div id="ds-stage"></div>
<script type="application/json" id="ds-preview-data">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>
${SWITCHER}
</body></html>
`
}

/**
 * 指定组合平铺在一页（待确认修改里展示新增 / 外观变化的组合）：每格带「类型 · 状态」说明，没有切换条。
 * 高度通过 postMessage({ pvHeight }) 告诉外层。
 */
export function componentGalleryHtml(c: Component, src: Source, keys: string[]): string {
  const all = new Map(renderCombos(c, { attrs: true, identities: identitiesOf(src.components.map((x) => x.data)) }).map((x) => [x.key, x]))
  const cells = keys.map((k) => all.get(k)).filter((x) => !!x)
    .map((x) => `<section class="ds-cell"><div class="ds-cap">${escapeHtml(x!.labels.join(" · "))}</div><div class="ds-box">${x!.html}</div></section>`).join("\n")
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(c.name)} ${escapeHtml(c.enName)}</title>
${pageCss(src, rulesCss(c.styles.rules))}
<style>${NO_SCROLLBAR}${FRAME}#ds-gallery{display:flex;flex-direction:column;gap:20px;margin:0;border:0;background:transparent;padding:20px 24px}#ds-gallery .ds-cap{display:block;padding:0;border:0;text-align:left;font:12px/1.6 "HarmonyOS Sans SC","PingFang SC",system-ui,sans-serif;color:rgba(0,0,0,.45);margin:0 0 8px}</style>
</head><body>
<div id="ds-gallery">
${cells}
</div>
<script>(() => { const report = () => parent !== window && parent.postMessage({ pvHeight: document.documentElement.scrollHeight }, "*"); new ResizeObserver(report).observe(document.body); report() })()</script>
</body></html>
`
}

export function patternPreviewHtml(p: Pattern, src: Source): string {
  const components = new Map(src.components.map((c) => [c.data.id, c.data]))
  const compCss = src.components.map((c) => rulesCss(c.data.styles.rules)).join("")
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(p.name)}</title>
${pageCss(src, compCss + rulesCss(p.styles?.rules ?? []))}
<style>html,body{overflow:auto}${NO_SCROLLBAR}</style>
</head><body style="width:${p.preview?.width ?? 1440}px">
${renderPattern(p, { components, identities: identitiesOf(src.components.map((x) => x.data)) })}
<script>${patternReport(p.preview?.width ?? 1440)}</script>
</body></html>
`
}

/** 放在网站 iframe 里时：页面宽度跟着 iframe 走（不再固定设计宽度），网站的格子按自身宽度响应式显示，
 *  「按设计尺寸查看」时网站把 iframe 设成设计宽度，看到的就是原样；同时把设计宽度和内容高度告诉网站。
 *  高度量 body：整屏高（100vh）的骨架 = iframe 视口高，局部样例 = 自身内容高（documentElement.scrollHeight 至少是视口高，量不出局部样例）。 */
const patternReport = (width: number) =>
  `(() => { if (parent === window) return; document.body.style.width = "auto"; const report = () => { const b = document.body; parent.postMessage({ pvPattern: 1, pvWidth: ${width}, pvHeight: Math.ceil(Math.max(b.scrollHeight, b.getBoundingClientRect().height)) }, "*") }; new ResizeObserver(report).observe(document.body); addEventListener("load", report); report() })()`
