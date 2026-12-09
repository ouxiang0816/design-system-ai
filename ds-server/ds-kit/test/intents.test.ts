// 意图规则唯一来源：SKILL.md「第一步」和登记文件 routing.text 一字不差；设计系统专属规则两处都有
import { expect, test } from "bun:test"
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { build } from "../src/build/build.ts"
import { loadSource, validateSource } from "../src/core/index.ts"

const FIXTURE = path.join(import.meta.dir, "fixtures/gts/source")

test("SKILL.md 的意图规则和登记文件 routing.text 是同一段", () => {
  const files = build(loadSource(FIXTURE), { version: "1.0.0" }).files
  const reg = JSON.parse(files.get("agent/OCTO_DESIGN_SYSTEM.json")!)
  const skill = files.get("agent/SKILL.md")!
  expect(reg.routing.text.length).toBeGreaterThan(100)
  expect(skill).toContain(reg.routing.text)
  expect(reg.routing.rules.map((r: { id: string }) => r.id)).toEqual(["chat", "ask", "make", "follow-up", "special", "unsure"])
})

test("system.json 里的专属规则进入 SKILL.md 和登记文件（在「专项任务」之前），并通过校验", () => {
  const dir = path.join(mkdtempSync(path.join(os.tmpdir(), "dskit-intents-")), "source")
  cpSync(FIXTURE, dir, { recursive: true })
  const sysFile = path.join(dir, "system.json")
  const sys = JSON.parse(readFileSync(sysFile, "utf8"))
  sys.intents = [{ id: "review", when: "评审已有页面", examples: ["这个页面符不符合规范"], action: "读 `README.md`，对页面运行 `scripts/check.mjs`，列出问题，不重新生成。" }]
  writeFileSync(sysFile, JSON.stringify(sys, null, 2))
  expect(validateSource(dir).errors.filter((e) => e.file === "system.json")).toEqual([])
  const files = build(loadSource(dir), { version: "1.0.0" }).files
  const reg = JSON.parse(files.get("agent/OCTO_DESIGN_SYSTEM.json")!)
  expect(reg.routing.rules.map((r: { id: string }) => r.id)).toEqual(["chat", "ask", "make", "follow-up", "review", "special", "unsure"])
  expect(files.get("agent/SKILL.md")!).toContain("- **评审已有页面**（这个页面符不符合规范）：读 `README.md`，对页面运行 `scripts/check.mjs`")
  expect(files.get("agent/SKILL.md")!).toContain(reg.routing.text)
})
