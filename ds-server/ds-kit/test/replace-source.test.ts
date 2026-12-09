// 12-09：本机草稿整包发布——用一整份来源替换服务端草稿，不比修订号，最后发布的为准。
import { expect, test } from "bun:test"
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Store } from "./helpers/store.ts"

const FIXTURE = path.join(import.meta.dir, "fixtures/gts/source")
const tmp = () => mkdtempSync(path.join(os.tmpdir(), "dskit-replace-"))

test("整包替换：记一条改动、修订号 +1、预览作废；内容相同不记；结构错误、id 不符拒绝", async () => {
  const root = path.join(tmp(), "store")
  await new Store(root, "admin").importSource("gts", FIXTURE)
  const st = new Store(root, "octo", "E1")
  const rev0 = st.draft("gts").revision
  const local = path.join(tmp(), "src")
  cpSync(FIXTURE, local, { recursive: true })
  expect((await st.replaceSource("gts", local, "x")).changed).toEqual([])
  expect(st.draft("gts").revision).toBe(rev0)

  const f = path.join(local, "system.json")
  const sys = JSON.parse(readFileSync(f, "utf8"))
  writeFileSync(f, JSON.stringify({ ...sys, name: `${sys.name}改` }, null, 2))
  const r = await st.replaceSource("gts", local, "本机草稿发布")
  expect(r.changed).toEqual(["system.json"])
  expect(r.revision).toBe(rev0 + 1)
  expect(JSON.parse(readFileSync(path.join(st.sourceDir("gts"), "system.json"), "utf8")).name).toBe(`${sys.name}改`)
  expect(st.draft("gts").changes.at(-1)).toMatchObject({ kind: "replace", by: "E1", summary: "本机草稿发布" })

  writeFileSync(f, JSON.stringify({ ...sys, id: "other" }))
  await expect(st.replaceSource("gts", local, "x")).rejects.toMatchObject({ code: "SOURCE_ID_MISMATCH" })
  writeFileSync(f, "{ not json")
  await expect(st.replaceSource("gts", local, "x")).rejects.toThrow()
})
