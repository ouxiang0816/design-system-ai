import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { identitiesOf, loadSource, renderCombo, validateSource } from "../src/core/index.ts"
import { sourceHash } from "../src/build/index.ts"

// W4: needs the alpha GTS work dir and the minimal-validation prototype source on this machine; skipped elsewhere.
const LEGACY = path.join(os.homedir(), ".octo-alpha/.config/octo/ds-workspace/gts/work")
const PROTO = path.resolve(import.meta.dir, "../../08_最小验证/ds-store/gts/source")
const ready = existsSync(path.join(LEGACY, "_trace/preview.src")) && existsSync(PROTO)
const run = () => {
  const out = path.join(mkdtempSync(path.join(os.tmpdir(), "dskit-mig-")), "source")
  const r = spawnSync("bun", [path.join(import.meta.dir, "../src/migrate/fromV6.ts"), PROTO, LEGACY, out], { encoding: "utf8" })
  if (r.status !== 0) throw new Error(r.stderr)
  return out
}

describe.skipIf(!ready)("GTS 全量迁移（fromV6）", () => {
  const out = ready ? run() : ""
  const src = ready ? loadSource(out) : (undefined as never)
  test("51 个组件、2 个 Pattern，校验 0 错误", () => {
    expect(src.components.length).toBe(51)
    expect(src.patterns.map((p) => p.data.id).sort()).toEqual(["form-page", "list-page"])
    const r = validateSource(src)
    expect(r.errors).toEqual([])
  }, 60000)
  test("可复现：两次迁移来源哈希一致", () => {
    expect(sourceHash(run())).toBe(sourceHash(out))
  }, 60000)
  test("每个组件有自己的根类，Pixso 关联落在 Button、Tabs 上", () => {
    for (const { data: c } of src.components) expect(c.styles.rules[0].selector).toMatch(/^\.[a-z][a-z0-9-]*$/)
    const linked = src.components.filter((c) => c.data.design?.pixso).map((c) => c.data.id).sort()
    expect(linked).toEqual(["button", "tabs"])
    expect(renderCombo(src.components.find((c) => c.data.id === "button")!.data).html).toStartWith('<button data-ds-component="button"')
  })
  test("和 v6 撞名的根类加 -box（input、table、form）", () => {
    const root = (id: string) => src.components.find((c) => c.data.id === id)!.data.styles.rules[0].selector
    expect([root("input"), root("table"), root("form")]).toEqual([".input-box", ".table-box", ".form-box"])
  })
  test("源规范写死的尺寸原样保留：不补造 Token，没有「导入补全」分组", () => {
    expect(Object.entries(src.tokens!.tokens).filter(([, t]) => t.meta?.addedAtImport)).toEqual([])
    expect(src.tokens!.groups.map((g) => g.id)).not.toContain("size-import")
    expect(src.tokens!.tokens["size-icon-md"]).toBeUndefined()
    const values = src.components.flatMap((c) => c.data.styles.rules.flatMap((r) => r.declarations.map((d) => d.value)))
    expect(values.filter((v) => /(?<![\w.-])[1-9]\d*px\b/.test(v)).length).toBeGreaterThan(40)
  })
  test("范式豁免逐条写明原因", () => {
    const waived = src.components.filter((c) => c.data.waivers?.length).map((c) => c.data.id).sort()
    expect(waived).toEqual(["anchor", "back-top", "breadcrumbs", "card", "pop-up-menu", "rate", "side-navigation", "switch", "table", "tree"])
    for (const id of waived) expect(src.components.find((c) => c.data.id === id)!.data.waivers![0].why).toContain("待设计确认")
  })
  test("Button 的识别类是 btn：对话框里的按钮、骨架里的按钮都带关联属性", () => {
    const b = src.components.find((c) => c.data.id === "button")!.data
    expect(b.design!.pixso!.identityClass).toBe("btn")
    const ids = identitiesOf(src.components.map((c) => c.data))
    const dialog = renderCombo(src.components.find((c) => c.data.id === "dialog")!.data, {}, { identities: ids }).html
    expect(dialog.match(/<button data-ds-component="button"/g)!.length).toBeGreaterThan(0)
    expect(dialog).not.toMatch(/<button(?![^>]*data-ds-component)[^>]*class="[^"]*\bbtn\b/)
  })
  test("迁移报告和 v6 基线对照表", () => {
    const base = JSON.parse(readFileSync(path.join(out, "../v6-baseline.json"), "utf8"))
    expect(Object.values(base).flat().length).toBe(350)
  })
})
