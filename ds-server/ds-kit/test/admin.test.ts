// W13：管理后台用到的后台接口——导入前检查（不写入）与只读预览、上架信息、封面、停用、按设计系统的管理员。
import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { writePackage } from "../src/package/package.ts"
import { canManage, permissionsFile } from "../src/store/permissions.ts"
import { Store, startService } from "./helpers/store.ts"

const FIXTURE = path.join(import.meta.dir, "fixtures/gts/source")
const OPTS = { converter: { name: "规范转化 Skill", version: "7.0.0" }, sourceSpec: { name: "gts设计规范", via: "规范 Skill 包" } }
function setup() {
  const work = mkdtempSync(path.join(os.tmpdir(), "dskit-admin-"))
  writePackage(FIXTURE, path.join(work, "gts.dsimport"), OPTS)
  return { work, root: path.join(work, "ds-store"), pkg: path.join(work, "gts.dsimport") }
}
const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex")

test("导入前检查：不写入；给出统计、组件列表和可打开的预览；再次导入前列出会覆盖的修改", async () => {
  const { root, pkg } = setup()
  const admin = new Store(root, "admin", "后台")
  const a = await admin.inspectPackage(pkg)
  expect(a).toMatchObject({ ok: true, target: { id: "gts", exists: false }, stats: { components: 2 } })
  expect(admin.listSystems()).toEqual([])
  expect(a.components.map((c) => c.id).sort()).toEqual(["button", "tabs"])
  expect(admin.inspectFile(a.previewId!, a.components[0].preview!)).toMatch(/\.html$/)
  expect(() => admin.inspectFile(a.previewId!, "../../registry.json")).toThrow()
  await admin.importPackage(pkg)
  const octo = new Store(root, "octo", "管理员")
  const b = octo.getSource("gts", "component", "button").content
  b.docs.summary = "Octo 里改过"
  await octo.putSource("gts", "component", "button", b, 1)
  const again = await admin.inspectPackage(pkg)
  expect(again.target).toMatchObject({ exists: true, changedFiles: 1, overwrite: { edits: [expect.objectContaining({ rev: 2 })] } })
})

test("上架信息：名称、作者、介绍、管理员、封面；停用后发布仍是停用；启用恢复", async () => {
  const { root, pkg } = setup()
  const admin = new Store(root, "admin", "后台")
  await admin.importPackage(pkg)
  await admin.updateListing("gts", { name: "GTS 设计系统（PC）", author: "设计中心", description: "PC 端", admins: ["张三", "张三", " "] })
  expect(admin.listSystems()[0]).toMatchObject({ name: "GTS 设计系统（PC）", author: "设计中心", admins: ["张三"], status: "unpublished" })
  await expect(admin.setCover("gts", Buffer.from("not an image"), "image/png")).rejects.toThrow()
  await admin.setCover("gts", PNG, "image/png")
  expect(admin.coverFile("gts")).toMatch(/cover\.png$/)
  await admin.updateListing("gts", { enabled: false })
  await new Store(root, "octo", "管理员").publish("gts", { note: "首发", version: "1.0.0" })
  expect(admin.listSystems()[0]).toMatchObject({ status: "disabled", version: "1.0.0" })
  expect(admin.listSystems()[0].default).toBe(false)
  await admin.updateListing("gts", { enabled: true })
  // 唯一的设计系统：重新启用后默认还给它
  expect(admin.listSystems()[0]).toMatchObject({ status: "published", default: true })
  await expect(new Store(root, "octo").updateListing("gts", { name: "x" })).rejects.toThrow()
})

test("按设计系统的管理员：permissions.json 指定当前用户且不是超级管理员时，只能管理列了他的设计系统", async () => {
  const { root, pkg } = setup()
  const admin = new Store(root, "admin", "后台")
  await admin.importPackage(pkg)
  mkdirSync(path.dirname(permissionsFile(root)), { recursive: true })
  writeFileSync(permissionsFile(root), JSON.stringify({ currentUser: "李四", superAdmin: false }))
  expect(canManage(root, "gts")).toBe(false)
  await admin.updateListing("gts", { admins: ["李四"] })
  expect(canManage(root, "gts")).toBe(true)
  expect(canManage(root)).toBe(false)
  writeFileSync(permissionsFile(root), JSON.stringify({ currentUser: "李四" }))
  expect(canManage(root, "other")).toBe(true)
})

test("服务接口：上传包检查、预览文件、上架信息、封面", async () => {
  const { root, pkg, work } = setup()
  const { spawnSync } = await import("node:child_process")
  spawnSync("zip", ["-qr", path.join(work, "gts.zip"), "."], { cwd: pkg })
  const svc = await startService({ store: root, role: "admin", by: "后台" })
  const h = { "x-ds-token": svc.token }
  try {
    const zip = await Bun.file(path.join(work, "gts.zip")).arrayBuffer()
    const r = await (await fetch(`${svc.url}/api/inspect`, { method: "POST", headers: { ...h, "content-type": "application/zip" }, body: zip })).json()
    expect(r.ok).toBe(true)
    const page = await fetch(`${svc.url}/api/inspect/${r.previewId}/site/${r.components[0].preview}`, { headers: h })
    expect(page.status).toBe(200)
    expect(await page.text()).toContain("<html")
    expect((await fetch(`${svc.url}/api/import`, { method: "POST", headers: { ...h, "content-type": "application/zip" }, body: zip })).status).toBe(200)
    const l = await (await fetch(`${svc.url}/api/systems/gts/listing`, { method: "PATCH", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ author: "设计中心" }) })).json()
    expect(l.system.author).toBe("设计中心")
    expect((await fetch(`${svc.url}/api/systems/gts/cover`, { method: "PUT", headers: { ...h, "content-type": "image/png" }, body: PNG })).status).toBe(200)
    const cover = await fetch(`${svc.url}/api/systems/gts/cover`, { headers: h })
    expect(cover.headers.get("content-type")).toBe("image/png")
  } finally {
    await svc.stop()
  }
})

test("导入前检查也做渲染检查：渲染问题列为待修复（和发布用同一项检查）", async () => {
  const { root, pkg } = setup()
  const overflow = async () => [{ code: "RENDER_OVERFLOW", level: "error" as const, file: "components/基础/button/component.json", path: "/template", message: "组合 x 的内容超出了组件自身宽度" }]
  const a = await new Store(root, "admin", "后台", { render: overflow }).inspectPackage(pkg)
  expect(a.ok).toBe(true)
  expect(a.errors.map((i) => i.code)).toContain("RENDER_OVERFLOW")
  expect(a.stats!.needsFix).toBeGreaterThan(0)
  const skipped = await new Store(root, "admin", "后台", { render: async () => { throw new Error("没有浏览器") } }).inspectPackage(pkg)
  expect(skipped.warnings.map((i) => i.code)).toContain("RENDER_SKIPPED")
})
