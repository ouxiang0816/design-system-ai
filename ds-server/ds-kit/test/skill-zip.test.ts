import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { zipFiles, crc32 } from "../src/package/zip.ts"
import { skillNameOf } from "../src/build/index.ts"
import { DsError } from "../src/store/index.ts"
import { Store } from "./helpers/store.ts"

const FIXTURE = path.join(import.meta.dir, "fixtures/gts/source")
const tmp = () => mkdtempSync(path.join(os.tmpdir(), "dskit-zip-"))
const unzip = (zip: string, to: string) => spawnSync("unzip", ["-q", "-o", zip, "-d", to], { encoding: "utf8" })

describe("Skill 包（12-09：Skill 名 design-system-<id>，发布时打 zip）", () => {
  test("Skill 名统一是 design-system-<id>", () => {
    expect(skillNameOf("ict")).toBe("design-system-ict")
  })

  test("zip 能被系统 unzip 解开，中文名和内容一致；同样内容打出同样字节", () => {
    const files = { "a/SKILL.md": "---\nname: x\n---\n", "a/中文.md": "规范".repeat(500), "a/b/empty.txt": "" }
    const z = zipFiles(files)
    expect(zipFiles(files).equals(z)).toBe(true)
    const d = tmp()
    writeFileSync(path.join(d, "x.zip"), z)
    const r = unzip(path.join(d, "x.zip"), path.join(d, "out"))
    expect(r.status).toBe(0)
    expect(readFileSync(path.join(d, "out/a/中文.md"), "utf8")).toBe("规范".repeat(500))
    expect(readFileSync(path.join(d, "out/a/b/empty.txt"), "utf8")).toBe("")
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926)
  })

  test("发布后版本目录里有 skill.zip（解开是 design-system-gts/SKILL.md）和来源快照；登记表里的旧 Skill 名被纠正", async () => {
    const root = path.join(tmp(), "store")
    await new Store(root, "admin").importSource("gts", FIXTURE)
    // 模拟旧数据：登记表里还是 <id>-design-system
    const regFile = path.join(root, "registry.json")
    const reg = JSON.parse(readFileSync(regFile, "utf8"))
    reg.systems.gts.skillName = "gts-design-system"
    writeFileSync(regFile, JSON.stringify(reg))
    const octo = new Store(root, "octo", "tester")
    expect(octo.registry().systems.gts.skillName).toBe("design-system-gts")
    await octo.publish("gts", { note: "首次发布", version: "2.3.0" })
    const rel = path.join(root, "gts/releases/r1")
    expect(existsSync(path.join(rel, "source/system.json"))).toBe(true)
    const z = octo.skillZip("gts", "current")
    expect(z).toMatchObject({ releaseId: "r1", skillName: "design-system-gts" })
    const out = tmp()
    expect(unzip(z.path, out).status).toBe(0)
    const skill = readFileSync(path.join(out, "design-system-gts/SKILL.md"), "utf8")
    expect(skill).toContain("name: design-system-gts")
    expect(octo.releaseSourceDir("gts", "current").dir).toBe(path.join(rel, "source"))
    expect(JSON.parse(readFileSync(regFile, "utf8")).systems.gts.skillName).toBe("design-system-gts")
  }, 60000)

  test("旧版本没有 skill.zip 时第一次要时补打；没有来源快照且草稿已改时报 SOURCE_MISSING", async () => {
    const root = path.join(tmp(), "store")
    await new Store(root, "admin").importSource("gts", FIXTURE)
    const octo = new Store(root, "octo", "tester")
    await octo.publish("gts", { note: "首次发布", version: "2.3.0" })
    const rel = path.join(root, "gts/releases/r1")
    rmSync(path.join(rel, "skill.zip"))
    rmSync(path.join(rel, "source"), { recursive: true })
    expect(existsSync(octo.skillZip("gts", "r1").path)).toBe(true)
    // 草稿没改：用草稿当来源
    expect(octo.releaseSourceDir("gts", "r1").dir).toBe(octo.sourceDir("gts"))
    const b = octo.getSource("gts", "component", "button")
    b.content.docs.summary = "改过"
    expect((await octo.putSource("gts", "component", "button", b.content, octo.draft("gts").revision)).written).toBe(true)
    let code = ""
    try { octo.releaseSourceDir("gts", "r1") } catch (e) { code = (e as DsError).code }
    expect(code).toBe("SOURCE_MISSING")
    let nf = ""
    try { octo.skillZip("gts", "r9") } catch (e) { nf = (e as DsError).code }
    expect(nf).toBe("NOT_FOUND")
  }, 60000)
})
