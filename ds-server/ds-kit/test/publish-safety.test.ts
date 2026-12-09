import { afterAll, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DsError, Store } from "../src/store/index.ts"
import { openBrowser, renderChecks, type Issue, type Source } from "../src/core/index.ts"

const roots: string[] = []
afterAll(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })))
const passed = async (): Promise<Issue[]> => []
async function setup(render: (source: Source) => Promise<Issue[]> = passed) {
  const root = mkdtempSync(path.join(os.tmpdir(), "dskit-safety-"))
  roots.push(root)
  await new Store(root, "admin").importSource("gts", path.join(import.meta.dir, "fixtures/gts/source"))
  return { root, store: new Store(root, "octo", "test", { render }) }
}
async function errorOf(p: Promise<unknown>) {
  try { await p; return undefined } catch (e) { if (e instanceof DsError) return e; throw e }
}
async function setRadius(s: Store, value: string) {
  const t = s.getSource("gts", "tokens")
  t.content.tokens["radius-size-normal"].$value = value
  return s.putSource("gts", "tokens", undefined, t.content, t.revision)
}
async function proposeRadius(s: Store) {
  const token = s.getSource("gts", "tokens").content.tokens["radius-size-normal"]
  const r = await s.propose("gts", { kind: "token", key: "radius-size-normal", content: { ...token, $value: "6px" }, summary: "圆角 6px" })
  expect(r.queued).toBe(true)
  return s.pendingList("gts").at(-1)!
}

test("过期提案不能覆盖后来的 8px 修改，提案保留", async () => {
  const { store: s } = await setup()
  const p = await proposeRadius(s)
  await setRadius(s, "8px")
  const rev = s.draft("gts").revision
  expect((await errorOf(s.acceptPending("gts", p.id)))?.code).toBe("REVISION_CONFLICT")
  expect(s.getSource("gts", "tokens").content.tokens["radius-size-normal"].$value).toBe("8px")
  expect(s.draft("gts").revision).toBe(rev)
  expect(s.pendingList("gts").map((x) => x.id)).toContain(p.id)
})

test("其他 Token 修改不影响提案；不同目标的提案可以连续接受", async () => {
  const { store: s } = await setup()
  const p = await proposeRadius(s)
  const t = s.getSource("gts", "tokens").content.tokens["space-size-8"]
  await s.propose("gts", { kind: "token", key: "space-size-8", content: { ...t, $value: "10px" }, summary: "间距 10px" })
  const p2 = s.pendingList("gts").at(-1)!
  await s.acceptPending("gts", p2.id)
  expect((await s.acceptPending("gts", p.id)).written).toBe(true)
  expect(s.pendingList("gts")).toEqual([])
  expect(s.getSource("gts", "tokens").content.tokens["space-size-8"].$value).toBe("10px")
})

test("并发接受同一提案只写一次，变更记录只有一次 accept", async () => {
  const { store: s } = await setup()
  const p = await proposeRadius(s)
  const revision = s.draft("gts").revision
  const results = await Promise.allSettled([s.acceptPending("gts", p.id), s.acceptPending("gts", p.id)])
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  expect(s.draft("gts").revision).toBe(revision + 1)
  expect(s.draft("gts").changes.filter((c) => c.kind === "accept")).toHaveLength(1)
})

test("没有 baseHash 的旧提案在草稿更新后不能接受", async () => {
  const { root, store: s } = await setup()
  const p = await proposeRadius(s)
  const d = s.draft("gts")
  delete (d.pending[0] as { baseHash?: string }).baseHash
  writeFileSync(path.join(root, "gts/draft.json"), JSON.stringify(d))
  await setRadius(s, "8px")
  expect((await errorOf(s.acceptPending("gts", p.id)))?.code).toBe("REVISION_CONFLICT")
})

test("没有 baseHash 的旧提案在草稿未变时仍可接受", async () => {
  const { root, store: s } = await setup()
  const p = await proposeRadius(s)
  const d = s.draft("gts")
  delete (d.pending[0] as { baseHash?: string }).baseHash
  writeFileSync(path.join(root, "gts/draft.json"), JSON.stringify(d))
  expect((await s.acceptPending("gts", p.id)).written).toBe(true)
})

test("同一组件在提案提交后改变，不能被旧组件定义覆盖", async () => {
  const { store: s } = await setup()
  const c = s.getSource("gts", "component", "button")
  await s.propose("gts", { kind: "component", key: "button", content: { ...c.content, docs: { ...c.content.docs, summary: "旧提案" } }, summary: "旧提案" })
  const p = s.pendingList("gts")[0]
  c.content.docs.summary = "后来的说明"
  await s.putSource("gts", "component", "button", c.content, c.revision)
  expect((await errorOf(s.acceptPending("gts", p.id)))?.code).toBe("REVISION_CONFLICT")
  expect(s.getSource("gts", "component", "button").content.docs.summary).toBe("后来的说明")
})

for (const code of ["RENDER_EMPTY", "RENDER_OVERFLOW", "RENDER_SKIPPED"]) {
  test(`${code} 阻止发布；旧指针不变，无残留版本`, async () => {
    let failure = false
    const { root, store: s } = await setup(async () => failure ? [{ code, level: code === "RENDER_SKIPPED" ? "warning" : "error", file: "button", path: "/template", message: code }] : [])
    await s.publish("gts", { note: "r1", version: "1.0.0" })
    await setRadius(s, "6px")
    failure = true
    const error = await errorOf(s.publish("gts", { note: "must fail" }))
    expect(error?.code).toBe(code === "RENDER_SKIPPED" ? "PUBLISH_RENDER_UNAVAILABLE" : "PUBLISH_RENDER_FAILED")
    expect(s.pointer("gts")!.current).toBe("r1")
    expect(readdirSync(path.join(root, "gts/releases"))).toEqual(["r1"])
    expect(s.draft("gts").baseRelease).toBe("r1")
  })
}

test("渲染异常阻止首次发布，没有指针和半成品目录", async () => {
  const { root, store: s } = await setup(async () => { throw new Error("browser crashed") })
  expect((await errorOf(s.publish("gts", { note: "must fail" })))?.code).toBe("PUBLISH_RENDER_FAILED")
  expect(s.pointer("gts")).toBeUndefined()
  expect(existsSync(path.join(root, "gts/releases/r1"))).toBe(false)
  expect(existsSync(path.join(root, "gts/releases/r1.building"))).toBe(false)
})

test("成功发布记录快照的组件和组合检查结果", async () => {
  let inspected: Source | undefined
  const { store: s } = await setup(async (src: Source) => { inspected = src; return [] })
  await s.publish("gts", { note: "checked", version: "1.0.0" })
  expect(inspected!.components).toHaveLength(2)
  expect(s.release("gts", "r1").checks.render).toMatchObject({ ok: true, components: 2, combos: 40 })
})

const browser = await openBrowser()
test.skipIf(!!browser)("默认发布器在浏览器不可用时明确拒绝发布", async () => {
  const { root } = await setup()
  const s = new Store(root, "octo")
  expect((await errorOf(s.publish("gts", { note: "no browser" })))?.code).toBe("PUBLISH_RENDER_UNAVAILABLE")
  expect(s.pointer("gts")).toBeUndefined()
}, 30000)
test.skipIf(!browser)("真实浏览器：不可见组件不能发布", async () => {
  try {
    const { store: s } = await setup((src: Source) => renderChecks(src, src.components.map((c) => c.data), browser))
    const c = s.getSource("gts", "component", "button")
    c.content.styles.rules[0].declarations.push({ prop: "display", value: "none" })
    expect((await s.putSource("gts", "component", "button", c.content, c.revision)).written).toBe(true)
    expect((await errorOf(s.publish("gts", { note: "hidden" })))?.code).toBe("PUBLISH_RENDER_FAILED")
  } finally { await browser!.close() }
}, 60000)

test("Agent 提交组件时就做渲染检查：内容撑出组件的提案不进待确认；组件本身较宽不算错", async () => {
  const browser = await openBrowser()
  if (!browser) return console.warn("跳过：没有浏览器")
  try {
  const { store } = await setup(async (source) => renderChecks(source, source.components.map((c) => c.data), browser))
  const btn = store.getSource("gts", "component", "button").content as { template: string; styles: { rules: { selector: string; declarations: { prop: string; value: string }[] }[] } }
  const spill = { ...btn, template: '<span class="btn" style="display:block;width:var(--size-icon-md)"><span style="display:block;width:calc(var(--size-icon-md) * 100)">x</span></span>' }
  const bad = await store.propose("gts", { kind: "component", key: "button", content: spill, summary: "撑破" })
  expect(bad.queued).toBe(false)
  expect(bad.errors.map((i) => i.code)).toContain("RENDER_OVERFLOW")
  const wide = { ...btn, styles: { ...btn.styles, rules: [...btn.styles.rules, { selector: ".btn", declarations: [{ prop: "display", value: "block" }, { prop: "width", value: "calc(var(--size-icon-md) * 50)" }] }] } }
  const ok = await store.propose("gts", { kind: "component", key: "button", content: wide, summary: "固定宽" })
  expect(ok.queued).toBe(true)
  } finally { await browser.close() }
}, 120000)
