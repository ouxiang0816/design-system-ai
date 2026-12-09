import { expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DsError } from "../src/store/index.ts"
import { Store } from "./helpers/store.ts"

const FIXTURE = path.join(import.meta.dir, "fixtures/gts/source")
async function setup() {
  const root = path.join(mkdtempSync(path.join(os.tmpdir(), "dskit-batch-")), "store")
  await new Store(root, "admin").importSource("gts", FIXTURE)
  return new Store(root, "octo", "管理员")
}
const err = async (p: Promise<unknown>) => { try { await p; return undefined } catch (e) { return (e as DsError).code } }

test("Token 和组件一起保存：一次校验、一个修订号、每项一条变更", async () => {
  const s = await setup()
  const tokens = s.getSource("gts", "tokens").content
  tokens.tokens["radius-size-normal"].$value = "6px"
  const button = s.getSource("gts", "component", "button").content
  button.docs.summary = "新的用途说明"
  const r = await s.putBatch("gts", [
    { kind: "tokens", content: tokens, summary: "圆角改为 6px" },
    { kind: "component", key: "button", content: button, summary: "改按钮文案" },
  ], 1)
  expect(r).toMatchObject({ written: true, revision: 2 })
  expect(s.changesSince("gts").map((c) => [c.rev, c.summary])).toEqual([[1, expect.stringContaining("导入")], [2, "圆角改为 6px"], [2, "改按钮文案"]])
  expect(s.getSource("gts", "component", "button").content.docs.summary).toBe("新的用途说明")
})

test("任一项不合规：整批都不写", async () => {
  const s = await setup()
  const tokens = s.getSource("gts", "tokens").content
  tokens.tokens["radius-size-normal"].$value = "6px"
  const button = s.getSource("gts", "component", "button").content
  button.styles.rules[1].declarations[0].value = "#ff0000"
  const r = await s.putBatch("gts", [{ kind: "tokens", content: tokens }, { kind: "component", key: "button", content: button }], 1)
  expect(r.written).toBe(false)
  expect(r.errors.map((e) => e.code)).toContain("PARADIGM_LITERAL_COLOR")
  expect(s.getSource("gts", "tokens").content.tokens["radius-size-normal"].$value).toBe("4px")
  expect(s.draft("gts").revision).toBe(1)
})

test("修订号不一致、改不存在的组件、改分类：拒绝", async () => {
  const s = await setup()
  const button = s.getSource("gts", "component", "button").content
  expect(await err(s.putBatch("gts", [{ kind: "component", key: "button", content: button }], 0))).toBe("REVISION_CONFLICT")
  expect(await err(s.putBatch("gts", [{ kind: "component", key: "nope", content: { ...button, id: "nope" } }], 1))).toBe("NOT_FOUND")
  expect(await err(s.putBatch("gts", [{ kind: "component", key: "button", content: { ...button, category: "别的分类" } }], 1))).toBe("SCHEMA_INVALID")
  expect(await err(s.putBatch("gts", [], 1))).toBe("SCHEMA_INVALID")
})

test("发布后 changesSince 清零", async () => {
  const s = await setup()
  await s.publish("gts", { note: "首发", version: "1.0.0" })
  expect(s.changesSince("gts")).toEqual([])
})
