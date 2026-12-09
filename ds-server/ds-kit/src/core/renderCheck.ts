// Browser render checks: every combination must render visibly and not overflow horizontally.
// Uses playwright-core with an installed Chromium; without a browser it reports RENDER_SKIPPED instead of passing silently.
import { existsSync, readdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import type { Component, Issue, Source } from "./types.ts"
import { keyframesCss, renderCombos, rulesCss } from "./render.ts"
import { tokensCss } from "./tokens.ts"

/** Find a Chromium executable: DS_KIT_CHROMIUM, then the Playwright cache. */
export function findChromium(): string | undefined {
  if (process.env.DS_KIT_CHROMIUM && existsSync(process.env.DS_KIT_CHROMIUM)) return process.env.DS_KIT_CHROMIUM
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? path.join(os.homedir(), process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright")
  if (!existsSync(cache)) return undefined
  const candidates = readdirSync(cache)
    .filter((d) => /^chromium(_headless_shell)?-\d+$/.test(d))
    .sort((a, b) => Number(b.split("-").pop()) - Number(a.split("-").pop()))
  for (const d of candidates) {
    for (const rel of [
      "chrome-headless-shell-mac-arm64/chrome-headless-shell", "chrome-headless-shell-mac-x64/chrome-headless-shell",
      "chrome-headless-shell-linux64/chrome-headless-shell", "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
      "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium", "chrome-linux/chrome",
    ]) {
      const p = path.join(cache, d, rel)
      if (existsSync(p)) return p
    }
  }
  return undefined
}

type Browser = { newPage: (o?: object) => Promise<Page>; close: () => Promise<void> }
type Route = { request: () => { url: () => string }; continue: () => Promise<void>; abort: () => Promise<void> }
type Page = { setContent: (h: string) => Promise<void>; evaluate: <T>(f: () => T) => Promise<T>; close: () => Promise<void>; route?: (url: string, fn: (r: Route) => unknown) => Promise<void> }

type Chromium = { launch: (o?: object) => Promise<unknown> }
/** playwright-core next to the kit, else playwright / playwright-core wherever Node can find it (NODE_PATH, the working folder). */
async function loadChromium(): Promise<Chromium | undefined> {
  try { return (await import("playwright-core")).chromium as Chromium } catch { /* not installed next to the kit */ }
  const { createRequire } = await import("node:module")
  for (const base of [import.meta.url, path.join(process.cwd(), "noop.js")])
    for (const name of ["playwright", "playwright-core"])
      try { return createRequire(base)(name).chromium as Chromium } catch { /* try next */ }
  return undefined
}

export async function openBrowser(): Promise<Browser | undefined> {
  const chromium = await loadChromium()
  if (!chromium) return undefined
  const exe = findChromium()
  try {
    return (await chromium.launch({ ...(exe ? { executablePath: exe } : {}), timeout: 10_000 })) as unknown as Browser
  } catch {
    return undefined
  }
}

/** Check every combination of the given components. Pass an open browser to reuse it across calls. */
export async function renderChecks(src: Source, components: Component[], browser?: Browser): Promise<Issue[]> {
  const own = browser ?? (await openBrowser())
  if (!own) return [{ code: "RENDER_SKIPPED", level: "warning", file: "", path: "", message: "环境里没有可用的无头浏览器，渲染检查未做", hint: "安装 Playwright Chromium 或设置 DS_KIT_CHROMIUM" }]
  const base = tokensCss(src.tokens!, src.system?.themes) + (src.vendoredCss ?? "") + rulesCss(src.styles?.rules ?? []) + keyframesCss(src.styles?.keyframes)
  // 后台服务器上跑：组件里引用的外部地址（图片、样式、字体）一律不请求，页面脚本不执行，
  // 免得借发布检查从服务器访问内网其他服务。测量只靠检查自己的 evaluate，不受影响。
  const page = await own.newPage({ viewport: { width: 1600, height: 900 }, javaScriptEnabled: false })
  await page.route?.("**/*", (r) => (/^(data|about|blob):/.test(r.request().url()) ? r.continue() : r.abort()))
  const out: Issue[] = []
  try {
    for (const c of components) {
      const file = src.components.find((x) => x.data.id === c.id)?.file ?? `components/${c.category}/${c.id}/component.json`
      const css = base + rulesCss(c.styles.rules)
      for (const x of renderCombos(c)) {
        await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div id="stage" style="box-sizing:content-box;width:${c.preview?.width ?? 600}px;padding:16px">${x.html}</div></body></html>`)
        // 舞台宽度跟着组件走：组件按设计的最小宽度超过舞台（如 760px 的顶部导航、含 640px 表格的表格组件）时，把舞台放大到这个宽度再测；
        // 只把「内容超出组件自身边界」算作溢出，不把「设计就这么宽」当错误。
        const r = await page.evaluate(() => {
          const stage = document.getElementById("stage")!
          const el = stage.firstElementChild as HTMLElement | null
          if (!el) return { w: 0, h: 0, stage: 0, overflow: false }
          const pad = 32
          const base = stage.clientWidth - pad
          // 组件能缩到的最小宽度（固定宽的根、或里面有固定宽的部分，如 640px 的表格）
          stage.style.width = "min-content"
          const own = Math.ceil(el.getBoundingClientRect().width)
          stage.style.width = `${Math.max(base, own)}px`
          const b = el.getBoundingClientRect()
          return { w: b.width, h: b.height, stage: stage.clientWidth - pad, overflow: stage.scrollWidth > stage.clientWidth + 1 }
        })
        if (r.w < 1 || r.h < 1) out.push({ code: "RENDER_EMPTY", level: "error", file, path: "/template", message: `组合 ${x.key} 渲染后不可见（宽 ${Math.round(r.w)}，高 ${Math.round(r.h)}）` })
        if (r.overflow) out.push({ code: "RENDER_OVERFLOW", level: "error", file, path: "/template", message: `组合 ${x.key} 的内容超出了组件自身宽度（舞台 ${Math.round(r.stage)}px）` })
      }
    }
  } finally {
    await page.close()
    if (!browser) await own.close()
  }
  return out
}
