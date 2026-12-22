// 12-21：后台启动时把工具包拷到数据目录。只改了模板（不改主文件）也要重新拷，否则构建 Skill 包一直用旧模板
import { expect, test } from "bun:test"
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { installKit } from "../src/design-system-store.ts"

const silent = { log() {}, warn() {}, error() {} } as never

test("只改了模板也重新安装工具包；没改就不动", async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "ds-install-kit-"))
  try {
    const res = path.join(tmp, "res")
    cpSync(path.resolve(import.meta.dir, "../resources/design-system-kit/v2"), path.join(res, "v2"), { recursive: true })
    const data = path.join(tmp, "data")
    const home = await installKit(data, res, silent)
    const tpl = "templates/check.mjs"
    expect(readFileSync(path.join(home, tpl), "utf8")).toBe(readFileSync(path.join(res, "v2", tpl), "utf8"))
    writeFileSync(path.join(res, "v2", tpl), "// 新版模板\n")
    await installKit(data, res, silent)
    expect(readFileSync(path.join(home, tpl), "utf8")).toBe("// 新版模板\n")
    // 数据目录里后台自己生成的东西（网站外壳之外）不受影响：没有改动时不重新拷
    writeFileSync(path.join(home, "mark.txt"), "x")
    await installKit(data, res, silent)
    expect(readFileSync(path.join(home, "mark.txt"), "utf8")).toBe("x")
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})
