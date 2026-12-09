// 内网版：仓库写操作外面可以套一层外部事务（后台用它把可变数据写进 MySQL）。
import { afterEach, expect, test } from "bun:test"
import { existsSync, mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { setStoreTransaction, type StoreTxnContext } from "../src/store/index.ts"
import { Store } from "./helpers/store.ts"

const FIXTURE = path.join(import.meta.dir, "fixtures/gts/source")
const roots: string[] = []
afterEach(() => { for (const r of roots.splice(0)) setStoreTransaction(r, undefined) })
function newRoot() {
  const root = path.join(mkdtempSync(path.join(os.tmpdir(), "dskit-txn-")), "store")
  roots.push(root)
  return root
}

test("未设置事务：行为不变", async () => {
  const root = newRoot()
  await new Store(root, "admin").importSource("gts", FIXTURE)
  expect(existsSync(path.join(root, "gts/source/system.json"))).toBe(true)
})

test("每个最外层写操作只进一次事务，嵌套的仓库级写操作并入同一事务", async () => {
  const root = newRoot()
  const calls: StoreTxnContext[] = []
  setStoreTransaction(root, async (ctx, fn) => { calls.push(ctx); return fn() })
  await new Store(root, "admin", "A001").importSource("gts", FIXTURE)
  const s = new Store(root, "octo", "E123")
  await s.publish("gts", { note: "首发", version: "1.0.0" }) // publish 内部还会写登记表
  await new Store(root, "admin", "A002").updateListing("gts", { description: "说明" })
  expect(calls.map((c) => [c.by, c.system ?? null])).toEqual([
    ["A001", "gts"],
    ["E123", "gts"],
    ["A002", null],
  ])
  for (const c of calls) expect(c.root).toBe(root)
})

test("事务失败时错误原样抛出", async () => {
  const root = newRoot()
  await new Store(root, "admin").importSource("gts", FIXTURE)
  setStoreTransaction(root, async (_ctx, fn) => { await fn(); throw new Error("db down") })
  await expect(new Store(root, "admin").updateListing("gts", { description: "x" })).rejects.toThrow("db down")
})

test("事务按仓库根目录区分", async () => {
  const a = newRoot(), b = newRoot()
  let n = 0
  setStoreTransaction(a, async (_ctx, fn) => { n++; return fn() })
  await new Store(b, "admin").importSource("gts", FIXTURE)
  expect(n).toBe(0)
  await new Store(a, "admin").importSource("gts", FIXTURE)
  expect(n).toBe(1)
})
