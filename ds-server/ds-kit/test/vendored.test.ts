// W14：编译好的 Tailwind（vendored）来源。单元部分总是跑；能源设计系统全量部分在本机有 v6 产物时跑。
import { describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { cssClassesOf } from "../src/core/css.ts"
import { prefixClasses } from "../src/core/render.ts"
import { loadSource } from "../src/core/io.ts"
import { validateSource } from "../src/core/validate.ts"
import { build, writeTree } from "../src/build/index.ts"
import { agentSelfCheck } from "../src/store/index.ts"
import { migrateV6 } from "../src/migrate/v6.ts"
import { isStorybookWorkDir } from "../src/migrate/storybook.ts"

const ENERGY = path.resolve(import.meta.dir, "../../04_产出件/设计系统/设计系统v5-Agent版回归/能源-预览站")

test("编译样式里的类名：转义还原（Tailwind 任意值、变体）", () => {
  const css = String.raw`.font-\[family-name\:var\(--x\)\]{} .enabled\:hover\:bg-\[var\(--y\)\]:hover:enabled{} @media (min-width:1px){.md\:flex{}} .\[\&\>tr\:last-child\>td\]\:border-b-0>tr{}`
  expect([...cssClassesOf(css)].sort()).toEqual(["[&>tr:last-child>td]:border-b-0", "enabled:hover:bg-[var(--y)]", "font-[family-name:var(--x)]", "md:flex"].sort())
})

test("加前缀时保留 vendored 类（HTML 转义也能认出）", () => {
  const keep = new Set(["flex", "[&>tr]:border-0"])
  expect(prefixClasses(`<div class="flex root [&amp;&gt;tr]:border-0">`, "dp", keep)).toBe(`<div class="flex dp-root [&amp;&gt;tr]:border-0">`)
})

describe.skipIf(!existsSync(path.join(ENERGY, "data/preview.css")))("能源设计系统（Storybook + Tailwind）", () => {
  test("转化：组件和骨架全部迁移、每个组合渲染与源预览一致、校验 0 错误；Agent 包自检 0 错误", () => {
    expect(isStorybookWorkDir(ENERGY)).toBe(true)
    const out = path.join(mkdtempSync(path.join(os.tmpdir(), "dskit-energy-")), "source")
    const r = migrateV6(ENERGY, out) as { components: { component: string; errors: string[] }[]; patterns: unknown[]; styleMode: string }
    expect(r.styleMode).toBe("vendored")
    expect(r.components.length).toBe(22)
    expect(r.patterns.length).toBe(8)
    expect(r.components.filter((c) => c.errors.length)).toEqual([])
    const src = loadSource(out)
    expect(src.system?.styleMode).toBe("vendored")
    expect(src.vendoredClasses.size).toBeGreaterThan(200)
    expect(validateSource(src).errors).toEqual([])
    const rel = mkdtempSync(path.join(os.tmpdir(), "dskit-energy-rel-"))
    const b = build(src, { version: "1.0.0" })
    expect(b.files.get("agent/components/dp.css")).toContain("tailwindcss")
    expect(b.files.get("agent/SKILL.md")).toContain("不要新写 Tailwind 工具类")
    writeTree(rel, b.files)
    expect(agentSelfCheck(rel)).toMatchObject({ ok: true })
  }, 120000)
})
