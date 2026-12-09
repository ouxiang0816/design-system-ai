import { describe, expect, test } from "bun:test"
import { mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { componentPreviewHtml, findChromium, loadSource } from "../src/core/index.ts"
import { checkFrames } from "../src/core/frameCheck.ts"

const exe = findChromium()

// 预览格契约检查器本身：好的页面通过；做坏的页面报出对应的那一条（转化 Skill 的预览格也用这个检查器）
describe.if(!!exe)("预览格契约检查器 check-frame", () => {
  test("工具包预览页通过；切换条外观写在 :host 上报 F2；列出没有组合的状态报 F3 / F4；没有接口报 F1", async () => {
    const src = loadSource(path.join(import.meta.dir, "fixtures/gts/source"))
    const c = structuredClone(src.components.find((x) => x.data.id === "button")!.data)
    c.exclude = [{ when: { state: "hover" }, why: "外观和默认一样" }]
    const good = componentPreviewHtml(c, src)
    const pages: Record<string, string> = {
      good,
      // 旧写法 1：外观写在宿主元素上、宿主没有行内隔离（能源 Tailwind 重置把切换条压到 28px 的那次）
      "bad-host": good.replace('<div id="ds-switch" style="all:initial;display:block"></div>', '<div id="ds-switch"></div>')
        .replace(":host{all:initial;display:block}", ":host{all:initial;display:block;padding:10px 16px;border-bottom:1px solid #ccc}").replace(".bar{display:block;box-sizing:border-box;margin:0;", ".bar{display:block;box-sizing:border-box;margin:0;padding:0!important;border:0!important;"),
      // 旧写法 2：所有状态都列，选到没有组合的退回默认（鸿蒙右键菜单选了没反应的那次）
      "bad-list": good.replace("o.hidden = o.disabled = !ok", "o.hidden = o.disabled = false").replace("show(nearest(axis.key, s.value))", "show(current())").replace("pick: (k, v) => show(nearest(k, String(v)))", "pick: (k, v) => { sel[k].value = String(v); show(current()) }"),
      "no-hook": good.replace("window.dsPreview = {", "window.dsPreviewX = {"),
    }
    const dir = mkdtempSync(path.join(os.tmpdir(), "frame-"))
    for (const [k, h] of Object.entries(pages)) writeFileSync(path.join(dir, k + ".html"), h)
    const r = (await checkFrames([dir]))!
    const rules = (k: string) => [...new Set(r.issues.filter((i) => path.basename(i.file) === k + ".html").map((i) => i.rule))].sort()
    expect(r.checked).toBe(4)
    expect(rules("good")).toEqual([])
    expect(rules("bad-host")).toEqual(["F2"])
    expect(rules("bad-list")).toEqual(["F3", "F4"])
    expect(rules("no-hook")).toEqual(["F1"])
  }, 60_000)
})
