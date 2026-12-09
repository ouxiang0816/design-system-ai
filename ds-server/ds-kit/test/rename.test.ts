// W11：改名与删除防护。改名后旧名在下一个主版本内仍可用（旧页面显示不变），新页面自检要求用新名；
// 删组件必须先停用并发布。
import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { build } from "../src/build/build.ts"
import { loadSource } from "../src/core/io.ts"
import { validateSource } from "../src/core/validate.ts"
import { DsError } from "../src/store/index.ts"
import { Store } from "./helpers/store.ts"
// 排版检查要开浏览器，只在专门的排版测试里打开（那里显式传 DS_CHECK_LAYOUT=1）
process.env.DS_CHECK_LAYOUT ??= "0"

const FIXTURE = path.join(import.meta.dir, "fixtures/gts/source")
async function setup() {
  const root = path.join(mkdtempSync(path.join(os.tmpdir(), "dskit-w11-")), "store")
  await new Store(root, "admin").importSource("gts", FIXTURE)
  const s = new Store(root, "octo", "管理员")
  await s.publish("gts", { note: "首发", version: "3.0.0" })
  return { s, root }
}
const code = async (p: Promise<unknown>) => { try { await p; return undefined } catch (e) { return (e as DsError).code } }
const agentFile = (root: string, rel: string) => {
  const ptr = JSON.parse(readFileSync(path.join(root, "gts/pointer.json"), "utf8")).current
  return path.join(root, "gts/releases", ptr, "agent", rel)
}
/** run the release's check.mjs on a page that uses the given class and token */
function check(root: string, cls: string, token: string) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dskit-page-"))
  const page = path.join(dir, "page.html")
  writeFileSync(page, `<!doctype html><link rel="stylesheet" href="tokens/tokens.css"><link rel="stylesheet" href="components/gts.css"><style>.page-x{border-radius:var(--${token})}</style><body><div class="gts-root"><span class="${cls}">x</span></div></body>`)
  const r = spawnSync("node", [agentFile(root, "scripts/check.mjs"), page], { encoding: "utf8" })
  return r.stdout
}

test("Token 改名：引用和组件样式跟着改；旧名作为别名保留到下下个主版本；新页面用旧名被自检拦下", async () => {
  const { s, root } = await setup()
  const r = await s.renameToken("gts", "radius-size-normal", "radius-normal", 1)
  expect(r).toMatchObject({ written: true, revision: 2 })
  const doc = s.getSource("gts", "tokens").content
  expect(doc.tokens["radius-normal"]).toBeDefined()
  expect(doc.tokens["radius-size-normal"]).toBeUndefined()
  expect(doc.aliases["radius-size-normal"]).toMatchObject({ to: "radius-normal", until: "5.0.0" })
  expect(JSON.stringify(s.getSource("gts", "component", "button").content)).toContain("var(--radius-normal)")
  expect(JSON.stringify(s.getSource("gts", "component", "button").content)).not.toContain("--radius-size-normal")
  expect(s.nextVersion("gts")).toBe("4.0.0")
  await s.publish("gts", { note: "改名" })
  const css = readFileSync(agentFile(root, "tokens/tokens.css"), "utf8")
  expect(css).toContain("--radius-size-normal: var(--radius-normal);")
  expect(check(root, "page-x", "radius-size-normal")).toContain("已改名为 --radius-normal")
  expect(check(root, "page-x", "radius-normal")).toContain("错误 0 个")
  // 到期：5.0.0 起不再输出旧名
  expect(build(loadSource(s.sourceDir("gts")), { version: "5.0.0" }).files.get("agent/tokens/tokens.css")).not.toContain("radius-size-normal")
  expect(await code(s.renameToken("gts", "radius-normal", "radius-size-big", 2))).toBe("ID_DUPLICATE")
})

test("别名不能和现有 Token 重名，指向的 Token 必须存在", async () => {
  const { s } = await setup()
  await s.renameToken("gts", "radius-size-normal", "radius-normal", 1)
  const dir = s.sourceDir("gts")
  const src = loadSource(dir)
  src.tokens!.tokens["radius-size-normal"] = { ...src.tokens!.tokens["radius-normal"], uid: "tk_again" }
  expect(validateSource(src).errors.map((e) => e.code)).toContain("ALIAS_CONFLICT")
  const src2 = loadSource(dir)
  src2.tokens!.aliases!["old-x"] = { to: "nope", until: "9.0.0" }
  expect(validateSource(src2).errors.map((e) => e.code)).toContain("ALIAS_TARGET_MISSING")
})

test("组件类名改名：新旧类名共用样式；片段只用新名；自检要求换新名", async () => {
  const { s, root } = await setup()
  const r = await s.renameComponentClass("gts", "button", "btn", "button", 1)
  expect(r).toMatchObject({ written: true })
  const c = s.getSource("gts", "component", "button").content
  expect(c.template).toContain('class="button')
  expect(c.styles.rules[0].selector).toBe(".button")
  expect(c.aliases).toEqual([expect.objectContaining({ from: "btn", to: "button", until: "5.0.0" })])
  await s.publish("gts", { note: "改类名" })
  const css = readFileSync(agentFile(root, "components/gts.css"), "utf8")
  expect(css).toMatch(/\.gts-button\.gts-primary,[^{]*\.gts-btn\.gts-primary\{/)
  expect(readFileSync(agentFile(root, "components/Button/snippets.html"), "utf8")).not.toMatch(/gts-btn(?![\w-])/)
  expect(check(root, "gts-btn gts-primary", "radius-size-normal")).toContain("已改名为 gts-button")
  const ok = check(root, "gts-button gts-primary", "radius-size-normal")
  expect(ok).not.toContain("已改名")
  expect(ok).not.toContain("不存在的类名")
  expect(await code(s.renameComponentClass("gts", "button", "button", "seg", 2))).toBe("ID_DUPLICATE")
})

test("删组件：先停用并发布，下一次才能删；停用后样式保留、目录里不再出现", async () => {
  const { s, root } = await setup()
  expect(await code(s.deleteComponent("gts", "tabs", 1))).toBe("DELETE_NEEDS_DEPRECATE")
  await s.setComponentStatus("gts", "tabs", "deprecated", 1)
  expect(await code(s.deleteComponent("gts", "tabs", 2))).toBe("DELETE_NEEDS_DEPRECATE")
  expect(s.nextVersion("gts")).toBe("3.1.0")
  await s.publish("gts", { note: "停用页签" })
  expect(readFileSync(agentFile(root, "components/index.md"), "utf8")).not.toContain("Tabs")
  expect(readFileSync(agentFile(root, "components/gts.css"), "utf8")).toContain(".gts-seg")
  expect(check(root, "gts-seg", "radius-size-normal")).toContain("已停用")
  const d = await s.deleteComponent("gts", "tabs", 2)
  expect(d).toMatchObject({ written: true })
  expect(s.getSource("gts", "index", "components").content.categories.flatMap((x: { items: string[] }) => x.items)).not.toContain("tabs")
  expect(s.nextVersion("gts")).toBe("4.0.0")
})
