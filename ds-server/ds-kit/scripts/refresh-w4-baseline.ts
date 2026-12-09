// W4 逐字节基线（10_GTS全量迁移/build）：和 test/package.test.ts 同样的步骤重新构建 GTS，列出差异；
// 核对差异都是预期的之后，加 --write 覆盖基线。
//   bun scripts/refresh-w4-baseline.ts           只列差异
//   bun scripts/refresh-w4-baseline.ts --write   覆盖基线
import { spawnSync } from "node:child_process"
import { cpSync, mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { migrateV6 } from "../src/migrate/v6.ts"
import { writePackage } from "../src/package/package.ts"
import { Store } from "../src/store/index.ts"

const K = path.resolve(import.meta.dir, "..")
const LEGACY = path.join(os.homedir(), ".octo-alpha/.config/octo/ds-workspace/gts/work")
const PROTO = path.resolve(K, "../08_最小验证/ds-store/gts/source")
const W4 = path.resolve(K, "../10_GTS全量迁移/build")
const OPTS = { converter: { name: "规范转化 Skill", version: "7.0.0" }, sourceSpec: { name: "gts设计规范（Markdown）", via: "规范 Skill 包" } }
const work = mkdtempSync(path.join(os.tmpdir(), "w4-"))
try {
  const report = migrateV6(LEGACY, path.join(work, "src/source"), PROTO, { specName: "gts设计规范（Markdown）" })
  writePackage(path.join(work, "src/source"), path.join(work, "gts.dsimport"), { ...OPTS, migrateReport: report as never })
  const root = path.join(work, "store")
  await new Store(root, "admin", "admin", { render: async () => [] }).importPackage(path.join(work, "gts.dsimport"))
  await new Store(root, "octo", "octo", { render: async () => [] }).publish("gts", { note: "导入包首发", version: "2.3.0" })
  const rel = path.join(root, "gts/releases/r1")
  const lines = spawnSync("diff", ["-rq", W4, rel], { encoding: "utf8" }).stdout.trim().split("\n").filter(Boolean)
  const diffs = lines.filter((l) => !l.endsWith(": release.json")).map((l) => l.replace(/^Files (\S+) and .*$/, "$1").replace(`${W4}/`, ""))
  console.log(diffs.length ? `${diffs.length} 个文件不同：\n${diffs.join("\n")}` : "和基线一致")
  if (process.argv.includes("--write") && diffs.length) {
    rmSync(W4, { recursive: true, force: true })
    cpSync(rel, W4, { recursive: true })
    rmSync(path.join(W4, "release.json"))
    console.log("已覆盖基线")
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}
