import { afterAll, describe, expect, test } from "bun:test"
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import os from "node:os"
import path from "node:path"
import { Store } from "./helpers/store.ts"

const FIXTURE = path.join(import.meta.dir, "fixtures/gts/source")
const CLI = path.join(import.meta.dir, "../src/cli/ds-kit.ts")

async function storeWithRelease() {
  const root = path.join(mkdtempSync(path.join(os.tmpdir(), "dskit-mcp-")), "store")
  await new Store(root, "admin").importSource("gts", FIXTURE)
  await new Store(root, "octo").publish("gts", { note: "首发", version: "3.0.1" })
  return root
}

/** A real MCP client over stdio, like Octo's. */
class Client {
  private p: ChildProcessWithoutNullStreams
  private buf = ""
  private waiting = new Map<number, (v: any) => void>()
  private seq = 0
  constructor(root: string, tools: "read" | "admin", env: Record<string, string> = {}) {
    this.p = spawn(process.execPath, [CLI, "mcp", "--store", root, "--tools", tools, "--by", "测试 Agent"], { env: { ...process.env, ...env } })
    this.p.stdout.on("data", (d) => {
      this.buf += d
      let i
      while ((i = this.buf.indexOf("\n")) >= 0) {
        const line = this.buf.slice(0, i)
        this.buf = this.buf.slice(i + 1)
        const msg = JSON.parse(line)
        this.waiting.get(msg.id)?.(msg)
      }
    })
  }
  request(method: string, params?: object): Promise<any> {
    const id = ++this.seq
    return new Promise((resolve) => {
      this.waiting.set(id, resolve)
      this.p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n")
    })
  }
  async call(name: string, args: object = {}) {
    const r = await this.request("tools/call", { name, arguments: args })
    return { error: !!r.result.isError, text: r.result.content[0].text as string }
  }
  close() { this.p.kill() }
}

const clients: Client[] = []
afterAll(() => clients.forEach((c) => c.close()))

describe("读取工具（所有 Make 会话）", async () => {
  const root = await storeWithRelease()
  const c = new Client(root, "read")
  clients.push(c)

  test("握手；只列出读取工具", async () => {
    const init = await c.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } })
    expect(init.result.serverInfo.name).toBe("octo-design-system")
    c.request("notifications/initialized")
    const list = await c.request("tools/list")
    const names = list.result.tools.map((t: { name: string }) => t.name)
    expect(names).toEqual(["ds_list_systems", "ds_get_guide", "ds_search_tokens", "ds_list_components", "ds_get_component", "ds_list_patterns", "ds_get_pattern", "ds_install_assets", "ds_check_page"])
  })
  test("ds_list_systems / ds_get_guide（全文和单节）", async () => {
    expect((await c.call("ds_list_systems")).text).toContain("gts　GTS 设计系统　V3.0.1　（默认）")
    const all = await c.call("ds_get_guide")
    expect(all.text).toStartWith("（V3.0.1）")
    expect(all.text).not.toMatch(/\{color-[a-z-]+\}/)
    const sec = await c.call("ds_get_guide", { section: "气质" })
    expect(sec.text).toStartWith("## 气质")
    expect(sec.text).not.toContain("## 颜色")
  })
  test("ds_search_tokens：按用途、名称、值都能找到", async () => {
    expect((await c.call("ds_search_tokens", { query: "color-brand" })).text).toContain("color-brand = #0067D1")
    expect((await c.call("ds_search_tokens", { query: "辅助文字", category: "typography" })).text).toContain("font-size-small = 12px / 20px")
    expect((await c.call("ds_search_tokens", { query: "没有这种东西" })).text).toContain("没有匹配")
  })
  test("ds_list_components / ds_get_component：默认片段带关联属性；指定组合；组合不存在时列出可用的", async () => {
    const list = (await c.call("ds_list_components")).text
    expect(list).toContain("button　按钮 Button　[通用类]　25 个组合　已关联 Pixso")
    const def = (await c.call("ds_get_component", { id: "Button" })).text
    expect(def).toContain('<button data-ds-component="button" data-pixso-file-key="ktaB_h0CgSfZUkSOoPua7Q"')
    expect(def).toContain("可用组合：variant=primary&state=default")
    const one = (await c.call("ds_get_component", { id: "button", combo: "variant=error&state=hover" })).text
    expect(one).toContain('class="gts-btn gts-error gts-hover"')
    expect((await c.call("ds_get_component", { id: "button", combo: "variant=nope" })).text).toContain("没有组合 variant=nope")
    expect((await c.call("ds_get_component", { id: "nope" })).error).toBe(true)
  })
  test("ds_install_assets：复制当前版本的样式；同版本再调跳过；ds_check_page 自检页面", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "dskit-art-"))
    const first = (await c.call("ds_install_assets", { dir })).text
    expect(first).toContain("已复制 V3.0.1")
    expect(readFileSync(path.join(dir, "gts-assets/tokens.css"), "utf8").split("\n")[0]).toBe("/* GTS 设计系统 3.0.1 · Token */")
    expect((await c.call("ds_install_assets", { dir })).text).toContain("样式已是 V3.0.1")
    const page = path.join(dir, "p.html")
    writeFileSync(page, `<!doctype html><html><head><link rel="stylesheet" href="gts-assets/tokens.css"><link rel="stylesheet" href="gts-assets/gts.css"></head><body class="gts-root"><div style="color:#ff0000">x</div></body></html>`)
    expect((await c.call("ds_check_page", { path: page })).text).toContain("写死颜色 #ff0000")
  })
  test("普通 Make 会话调不到管理工具", async () => {
    const r = await c.call("ds_propose", { kind: "token", key: "x", content: null, summary: "x" })
    expect(r.error).toBe(true)
    expect(r.text).toContain("没有工具 ds_propose")
  })
})

describe("管理工具（管理会话）与待确认", async () => {
  const root = await storeWithRelease()
  const c = new Client(root, "admin")
  clients.push(c)
  const octo = new Store(root, "octo")

  test("ds_get_source 读草稿；ds_validate 只校验不写入", async () => {
    const t = JSON.parse((await c.call("ds_get_source", { kind: "token", key: "color-brand" })).text)
    expect(t).toMatchObject({ revision: 1, token: "color-brand" })
    const comp = JSON.parse((await c.call("ds_get_source", { kind: "component", key: "button" })).text)
    comp.content.styles.rules[1].declarations[0].value = "#123456"
    const v = (await c.call("ds_validate", { kind: "component", key: "button", content: comp.content })).text
    expect(v).toContain("不通过")
    expect(v).toContain("PARADIGM_LITERAL_COLOR")
    expect(octo.draft("gts").revision).toBe(1)
  })
  // alpha：模型 / 客户端把 content 序列化成 JSON 字符串传进来，曾报「内容必须是 JSON 对象」
  test("content 是 JSON 字符串时按对象处理；不是有效 JSON 时说明原因", async () => {
    const comp = JSON.parse((await c.call("ds_get_source", { kind: "component", key: "button" })).text).content
    expect((await c.call("ds_validate", { kind: "component", key: "button", content: JSON.stringify(comp) })).text).toContain("通过")
    const tok = JSON.parse((await c.call("ds_get_source", { kind: "token", key: "radius-size-normal" })).text).content
    expect((await c.call("ds_validate", { kind: "token", key: "radius-size-normal", content: JSON.stringify(tok) })).text).toContain("通过")
    expect((await c.call("ds_validate", { kind: "component", key: "button", content: "{坏的" })).text).toContain("不是有效 JSON")
    expect(octo.draft("gts").revision).toBe(1)
  })
  test("ds_propose：不合规不提交；合规进入待确认，不改草稿；管理员接受后写入", async () => {
    const bad = (await c.call("ds_propose", { kind: "token", key: "color-brand", content: { uid: "tk_x", $type: "color", $value: "{no-such}", group: "color-14", tier: "semantic" }, summary: "坏的" })).text
    expect(bad).toContain("没有提交")
    const tok = JSON.parse((await c.call("ds_get_source", { kind: "token", key: "radius-size-normal" })).text).content
    const ok = (await c.call("ds_propose", { kind: "token", key: "radius-size-normal", content: { ...tok, $value: "6px" }, summary: "普通圆角改为 6px" })).text
    expect(ok).toContain("已提交，等待管理员")
    const pending = octo.pendingList("gts")
    expect(pending).toEqual([expect.objectContaining({ kind: "token", key: "radius-size-normal", summary: "普通圆角改为 6px", by: "测试 Agent", baseRevision: 1 })])
    expect(octo.getSource("gts", "tokens").content.tokens["radius-size-normal"].$value).toBe("4px")
    const r = await octo.acceptPending("gts", pending[0].id)
    expect(r.written).toBe(true)
    expect(octo.getSource("gts", "tokens").content.tokens["radius-size-normal"].$value).toBe("6px")
    expect(octo.pendingList("gts")).toEqual([])
    expect(octo.draft("gts").changes.at(-1)).toMatchObject({ kind: "accept", summary: "接受 Agent 的修改：普通圆角改为 6px" })
  })
  test("拒绝：只从待确认里移除", async () => {
    const tok = JSON.parse((await c.call("ds_get_source", { kind: "token", key: "space-size-8" })).text).content
    await c.call("ds_propose", { kind: "token", key: "space-size-8", content: { ...tok, $value: "10px" }, summary: "间距改为 10px" })
    const [p] = octo.pendingList("gts")
    const rev = octo.draft("gts").revision
    await octo.rejectPending("gts", p.id)
    expect(octo.pendingList("gts")).toEqual([])
    expect(octo.draft("gts").revision).toBe(rev)
  })
  test("读取工具总是当前发布版本（草稿的修改发布后才可见）", async () => {
    expect((await c.call("ds_search_tokens", { query: "radius-size-normal" })).text).toContain("radius-size-normal = 4px")
    await octo.publish("gts", { note: "改圆角" })
    expect((await c.call("ds_search_tokens", { query: "radius-size-normal" })).text).toContain("radius-size-normal = 6px")
    expect(existsSync(path.join(root, "gts/releases/r2"))).toBe(true)
  })
})

describe("管理员权限与 Pixso 关联（W9）", async () => {
  test("当前用户不是管理员：管理工具一律拒绝，读取工具照常", async () => {
    const root = await storeWithRelease()
    mkdirSync(path.join(root, "../ds-kit"), { recursive: true })
    writeFileSync(path.join(root, "../ds-kit/permissions.json"), JSON.stringify({ currentUserIsAdmin: false }))
    const c = new Client(root, "admin")
    clients.push(c)
    const r = await c.call("ds_get_source", { kind: "token", key: "color-brand" })
    expect(r.error).toBe(true)
    expect(r.text).toContain("FORBIDDEN")
    expect((await c.call("ds_list_systems")).error).toBe(false)
    // permissions file broken -> no rights
    writeFileSync(path.join(root, "../ds-kit/permissions.json"), "{oops")
    expect((await c.call("ds_get_source", { kind: "token", key: "color-brand" })).error).toBe(true)
  })
  test("ds_link_pixso：通过桌面端读取 Pixso 组件，生成 design.pixso 并提交待确认（保留识别类）", async () => {
    const root = await storeWithRelease()
    const mapping = { url: "https://pixso.cn/app/design/f1?item-id=9:9", fileKey: "f1", nodeId: "9:9", designName: "新按钮", variantCount: 12 }
    let gotToken = ""
    const server = createServer((req, res) => {
      gotToken = String(req.headers["x-dsm-token"])
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify({ mapping }))
    })
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()))
    const port = (server.address() as { port: number }).port
    const c = new Client(root, "admin", { DS_DSM_URL: `http://127.0.0.1:${port}`, DS_DSM_TOKEN: "tok" })
    clients.push(c)
    const octo = new Store(root, "octo")
    const comp = octo.getSource("gts", "component", "button").content
    comp.design.pixso.identityClass = "btn"
    await octo.putSource("gts", "component", "button", comp, octo.draft("gts").revision)
    const t = (await c.call("ds_link_pixso", { id: "button", url: mapping.url })).text
    expect(t).toContain("已读取 Pixso 组件「新按钮」")
    expect(gotToken).toBe("tok")
    const [p] = octo.pendingList("gts")
    expect(p).toMatchObject({ kind: "component", key: "button", summary: "关联 Pixso：按钮 → 新按钮" })
    expect((p.content as any).design.pixso).toMatchObject({ fileKey: "f1", nodeId: "9:9", identityClass: "btn" })
    server.close()
  })
  test("没有桌面端时 ds_link_pixso 说明原因", async () => {
    const c = new Client(await storeWithRelease(), "admin", { DS_DSM_URL: "", DS_DSM_TOKEN: "" })
    clients.push(c)
    const r = await c.call("ds_link_pixso", { id: "button", url: "https://pixso.cn/app/design/x?item-id=1:1" })
    expect(r.error).toBe(true)
    expect(r.text).toContain("需要 Octo 桌面端")
  })
})
