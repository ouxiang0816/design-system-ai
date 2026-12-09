// 预览格契约。网站框架是稳定的，设计系统只是放进来的数据。
// 组件预览格有两份实现：工具包的 preview.ts（Octo / 后台网站用）和转化 Skill 的 preview_runtime.js（Skill 预览站用）。
// 两边界面可以不同（下拉框 / 分段按钮），但都必须满足同一份契约，并用这里同一个检查器检查：
//   F1 页面提供检查接口 window.dsPreview = { axes(), current(), pick(k, v), combos(), frame: { bar, stage } }
//      axes()    切换条上当前列出的轴和取值 [{ key, state?, options: [{ value }] }]，状态轴带 state: true
//      current() 当前显示的组合 { 轴: 取值 }；pick(k, v) 等同于用户在切换条上选这个取值
//      combos()  全部组合键 "k=v&k=v"；frame.bar 切换条宿主元素，frame.stage 预览区元素
//   F2 框架隔离：页面里加入一组破坏性的全局样式后，切换条位置和尺寸、预览区边距、底色、列出的取值都和加之前一样
//   F3 只列有组合的取值：变体列出「有组合用到的」取值；状态列出「当前变体下有组合的」取值，不多不少
//   F4 列出的每个取值，选了都切到含这个取值的已有组合（不会没有反应）
//   F5 预览区背后是白底或透明（透明时由网站单元格的白底托底）
// 见转化 Skill references/失败案例.md 案例 11、12。
import { existsSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { openBrowser } from "./renderCheck.ts"

/** 破坏性的全局样式：Tailwind 式全局重置、改整页底色 / 边距 / 滚动、改所有 div 的布局和底色、隐藏表单控件。 */
export const HOSTILE_CSS = "*,::before,::after{margin:0;padding:0;border:0 solid;font:inherit}html,body{background:rgb(200 0 0);overflow:hidden;min-height:900px;margin:30px;padding:30px}div,span{display:flex;padding:0;margin:0;background:rgb(0 200 0)}label,select,button{display:none}"

export type FrameIssue = { file: string; rule: "F1" | "F2" | "F3" | "F4" | "F5"; message: string }
type Page = { goto: (u: string) => Promise<unknown>; evaluate: <T, A>(f: (a: A) => T, a?: A) => Promise<T>; waitForTimeout: (ms: number) => Promise<void>; close: () => Promise<void> }
type Browser = { newPage: (o?: object) => Promise<Page>; close: () => Promise<void> }

/** 目录里的 html 递归展开；只检查带组合数据的组件预览页（Pattern 等没有切换条的页面跳过）。 */
export function previewFiles(inputs: string[]): string[] {
  const out: string[] = []
  const walk = (p: string) => {
    if (!existsSync(p)) return
    if (statSync(p).isDirectory()) for (const n of readdirSync(p).sort()) walk(path.join(p, n))
    else if (p.endsWith(".html")) out.push(path.resolve(p))
  }
  inputs.forEach(walk)
  return out
}

const metrics = () => {
  const d = (window as unknown as { dsPreview?: { frame: { bar: Element; stage: Element }; axes: () => { key: string; options: { value: unknown }[] }[] } }).dsPreview
  if (!d) return null
  const { bar, stage } = d.frame, r = bar.getBoundingClientRect(), s = getComputedStyle(stage)
  const bg = (el: Element | null): string => {
    for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (c !== "rgba(0, 0, 0, 0)" && c !== "transparent") return c }
    return "transparent"
  }
  const sr = stage.getBoundingClientRect()
  return {
    // 切换条和预览区的间距（切换条在上或在下都行；不用绝对位置：组件内容被全局样式改了高度时，下方切换条的位置会跟着动，那是数据影响组件，不是框架问题）
    barGap: Math.round(r.top >= sr.bottom - 1 ? r.top - sr.bottom : sr.top - r.bottom), barLeft: Math.round(r.left), barHeight: Math.round(r.height), barWidth: Math.round(r.width),
    stageTop: Math.round(sr.top), stageLeft: Math.round(sr.left), stagePadding: s.padding, background: bg(stage),
    axes: JSON.stringify(d.axes().map((a) => [a.key, a.options.map((o) => String(o.value))])),
  }
}

/** 检查一个预览页；没有组合数据的页面返回 null（不是组件预览格）。 */
async function checkPage(page: Page, file: string): Promise<FrameIssue[] | null> {
  await page.goto("file://" + file)
  await page.waitForTimeout(150)
  const kind = await page.evaluate(() => !!document.getElementById("ds-preview-data") || !!document.getElementById("pv-data"))
  if (!kind) return null
  const out: FrameIssue[] = []
  const add = (rule: FrameIssue["rule"], message: string) => out.push({ file, rule, message })
  const clean = await page.evaluate(metrics)
  if (!clean) { add("F1", "页面没有提供检查接口 window.dsPreview"); return out }

  // F3 / F4：逐轴逐个取值地选，每次都检查列出的取值是否正好是该列的
  const r = await page.evaluate(() => {
    const d = (window as unknown as { dsPreview: { axes: () => { key: string; state?: boolean; options: { value: unknown }[] }[]; current: () => Record<string, unknown>; pick: (k: string, v: unknown) => void; combos: () => string[] } }).dsPreview
    const combos = d.combos().map((k) => Object.fromEntries(k.split("&").map((kv) => [kv.slice(0, kv.indexOf("=")), kv.slice(kv.indexOf("=") + 1)])))
    const has = new Set(d.combos())
    const str = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]))
    const keyOf = (o: Record<string, string>, keys: string[]) => keys.map((k) => `${k}=${o[k]}`).join("&")
    const keys = d.combos()[0]?.split("&").map((kv) => kv.slice(0, kv.indexOf("="))) ?? []
    const f3: string[] = [], f4: string[] = []
    const listedOk = () => {
      const cur = str(d.current()), last = d.axes().find((a) => a.state)?.key
      for (const a of d.axes()) {
        const listed = a.options.map((o) => String(o.value)).sort()
        const want = [...new Set(combos.filter((c) => a.key !== last || keys.every((k) => k === last || c[k] === cur[k])).map((c) => c[a.key]))].sort()
        if (JSON.stringify(listed) !== JSON.stringify(want)) f3.push(`${keyOf(cur, keys)} 时「${a.key}」列出 ${listed.join("、") || "（无）"}，应为 ${want.join("、")}`)
      }
    }
    listedOk()
    for (const a of d.axes()) for (const o of a.options) {
      d.pick(a.key, o.value)
      const cur = str(d.current())
      if (cur[a.key] !== String(o.value) || !has.has(keyOf(cur, keys))) f4.push(`选「${a.key}=${String(o.value)}」后显示的是 ${keyOf(cur, keys)}`)
      listedOk()
    }
    return { f3: [...new Set(f3)], f4 }
  })
  r.f3.slice(0, 3).forEach((m) => add("F3", m))
  r.f4.slice(0, 3).forEach((m) => add("F4", m))

  // F2：重新打开，加破坏性全局样式，和干净时比
  await page.goto("file://" + file)
  await page.waitForTimeout(150)
  const base = await page.evaluate(metrics)
  await page.evaluate((css: string) => { const s = document.createElement("style"); s.textContent = css; document.head.append(s) }, HOSTILE_CSS)
  await page.waitForTimeout(50)
  const dirty = await page.evaluate(metrics)
  if (base && dirty) for (const k of Object.keys(base) as (keyof typeof base)[]) if (base[k] !== dirty[k]) add("F2", `加入全局样式后 ${k} 变了：${base[k]} → ${dirty[k]}`)

  // F5
  if (base && !/^(transparent|rgb\(255, 255, 255\))$/.test(base.background)) add("F5", `预览区背后的底色是 ${base.background}，应为白色或透明`)
  return out
}

/** 检查若干预览页（文件或目录）。没有无头浏览器时返回 undefined。 */
export async function checkFrames(inputs: string[]): Promise<{ checked: number; issues: FrameIssue[] } | undefined> {
  const browser = (await openBrowser()) as unknown as Browser | undefined
  if (!browser) return undefined
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } })
  let checked = 0
  const issues: FrameIssue[] = []
  try {
    for (const f of previewFiles(inputs)) {
      const r = await checkPage(page, f)
      if (r) { checked++; issues.push(...r) }
    }
  } finally {
    await browser.close()
  }
  return { checked, issues }
}
