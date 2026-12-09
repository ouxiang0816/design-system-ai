#!/usr/bin/env bun
// ds-kit command line. W1: validate; W2: --render; W3: build; W5: store / serve; W6: migrate-v6 / pack / export-v6 / check-package; W8: mcp. Later workblocks add render / build / import / publish / rollback.
import { KIT_VERSION, loadSource, renderChecks, validateSource } from "../core/index.ts"
import { build, buildHash, writeTree } from "../build/index.ts"
import { DsError, Store, startService, type Role, type SourceKind } from "../store/index.ts"
import { writePackage, checkPackage, openPackage } from "../package/package.ts"
import { migrateV6 } from "../migrate/v6.ts"
import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { readFileSync as readText } from "node:fs"

const [cmd, ...args] = process.argv.slice(2)
const usage = `ds-kit ${KIT_VERSION}
  ds-kit validate <source dir> [--render] [--json]   校验来源目录；--render 加做浏览器渲染检查；有错误时退出码为 1
  ds-kit build <source dir> <out dir> [--version 1.0.0] [--only id,id]
                                           构建 site/ + agent/；先校验，有错误不构建；只重写内容变了的文件；--only 只重建这些组件 / Pattern 的单项文件
  ds-kit store status   <store> [id]                         仓库目录 / 一个设计系统的状态
  ds-kit store import   <store> <id> <source dir> [--confirm]  （后台角色）整体导入来源
  ds-kit store get      <store> <id> <kind> [key]            读来源（kind：system tokens styles component pattern guide index）
  ds-kit store put      <store> <id> <kind> [key] --file <json|md> --rev <修订号> [--summary 说明]
  ds-kit store preview  <store> <id> [--only a,b]            试构建到 preview/
  ds-kit store publish  <store> <id> --note <说明> [--version x.y.z] [--allow-unchanged]（草稿没变也重新构建发布）
  ds-kit store rollback <store> <id> <releaseId>
  ds-kit store resolve  <store> <session> <system>           会话使用的版本（首次调用时绑定）
  ds-kit store upgrade  <store> <session> <system>
  ds-kit store import-package <store> <包文件夹或 zip> [--confirm]   （后台角色）按第 10 节检查后导入
  ds-kit store pending  <store> <id>                         列出待确认的修改（Agent 提交的提案）
  ds-kit store diff     <store> <id> <提案编号>              看一项提案改前 / 改后的字段差异
  ds-kit store accept   <store> <id> <提案编号>              接受：再校验一次后写入草稿（提交后被别人改过时拒绝）
  ds-kit store reject   <store> <id> <提案编号>              拒绝：丢掉这一项，草稿不变
  ds-kit serve --store <dir> --role octo|admin [--port N] [--token T] [--by 名字]   启动本地服务，输出 { url, token }
  ds-kit migrate-v6 <v6 工作目录> <输出 source> [--proto <原型 source>]   v6 产物 → 标准来源
  ds-kit pack <source> <输出 .dsimport> --spec <源规范名> [--spec-version v] [--via 方式] [--converter 名称] [--converter-version v] [--trace 目录]
  ds-kit export-v6 <v6 工作目录> <输出 .dsimport> --spec <源规范名> [...pack 的参数] [--proto 目录]   = migrate-v6 + pack（转化 Skill 第 8 阶段）
  ds-kit check-package <包文件夹或 zip>                     只做后台的导入检查，不写入
  ds-kit check-frame <预览 html 或目录...>                  预览格契约检查（框架隔离、只列有组合的取值、切换有反应、白底；需要 Playwright）
  ds-kit compare-v6 <v6 工作目录> <迁移出的 source> <报告目录>   每个组合和 v6 预览逐像素对比（需要 Playwright）
  ds-kit mcp --store <dir> [--tools read|admin] [--by 名字]   Agent 用的设计系统工具（MCP，stdio）
  ds-kit tidy-templates <source> [--write] [--only a,b]   把「多形态」组件模板整理成一个结构（每个组合渲染结果不变才采用）`

if (cmd === "validate" && args[0]) {
  const r = validateSource(args[0])
  if (args.includes("--render") && r.ok) {
    const src = loadSource(args[0])
    for (const i of await renderChecks(src, src.components.map((c) => c.data))) (i.level === "error" ? r.errors : r.warnings).push(i)
    r.ok = r.errors.length === 0
  }
  if (args.includes("--json")) console.log(JSON.stringify(r, null, 2))
  else {
    for (const i of [...r.errors, ...r.warnings]) console.log(`${i.level === "error" ? "✗" : "!"} ${i.code}  ${i.file}${i.path ? " " + i.path : ""}\n    ${i.message}${i.hint ? "\n    → " + i.hint : ""}`)
    console.log(`${r.ok ? "通过" : "不通过"}：错误 ${r.errors.length} 个，提醒 ${r.warnings.length} 个`)
  }
  process.exit(r.ok ? 0 : 1)
}
if (cmd === "build" && args[0] && args[1]) {
  const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
  const r = validateSource(args[0])
  if (!r.ok) {
    for (const i of r.errors) console.log(`✗ ${i.code}  ${i.file}${i.path ? " " + i.path : ""}\n    ${i.message}`)
    console.log(`校验不通过（错误 ${r.errors.length} 个），没有构建`)
    process.exit(1)
  }
  const only = opt("--only")?.split(",").filter(Boolean)
  const t = performance.now()
  const b = build(loadSource(args[0]), { version: opt("--version") ?? "0.0.0", only })
  const w = writeTree(args[1], b.files, { prune: !only })
  console.log(`构建完成 ${Math.round(performance.now() - t)}ms：${b.stats.files} 个文件（写入 ${w.written.length}，未变 ${w.unchanged}，删除 ${w.removed.length}）`)
  console.log(`组件 ${b.stats.components}、组合 ${b.stats.combos}、Pattern ${b.stats.patterns}、Token ${b.stats.tokens}、已关联 Pixso ${b.stats.pixsoLinked}；内容哈希 ${buildHash(b.files)}`)
  process.exit(0)
}
if (cmd === "mcp") {
  const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
  const { serveMcp } = await import("../mcp/server.ts")
  await serveMcp(opt("--store")!, { tools: opt("--tools") === "admin" ? "admin" : "read", by: opt("--by") })
  process.exit(0)
}
if (cmd === "tidy-templates" && args[0]) {
  const { unifyComponent } = await import("../migrate/unify.ts")
  const { writeFileSync } = await import("node:fs")
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : undefined
  const src = loadSource(args[0])
  let changed = 0, failed = 0
  for (const { file, data: c } of src.components) {
    if (!/\{\{#shape\d+\}\}/.test(c.template) || (only && !only.includes(c.id))) continue
    const r = unifyComponent(c)
    if (!r.ok) { failed++; console.log(`  ✗ ${c.id}：${r.mismatches.length} 个组合渲染结果会变，保持原样（${r.mismatches.slice(0, 3).join("、")}）`); continue }
    changed++
    console.log(`  ✓ ${c.id}：${r.before} 个形态 → 一个结构，模板 ${c.template.length} → ${r.component.template.length} 字符`)
    if (args.includes("--write")) writeFileSync(path.join(args[0], file), JSON.stringify(r.component, null, 2) + "\n")
  }
  const after = loadSource(args[0]).components.filter((x) => /\{\{#shape\d+\}\}/.test(x.data.template)).length
  console.log(`整理 ${changed} 个，保持原样 ${failed} 个；${args.includes("--write") ? `写入后仍有多形态的组件 ${after} 个` : "（试运行，加 --write 写入）"}`)
  if (args.includes("--write")) { const v = validateSource(args[0]); console.log(v.ok ? "校验通过" : `校验有 ${v.errors.length} 个错误`); process.exit(v.ok ? 0 : 1) }
  process.exit(0)
}
if (cmd === "check-frame") {
  const { checkFrames } = await import("../core/frameCheck.ts")
  const r = await checkFrames(args.filter((a) => !a.startsWith("--")))
  if (!r) { console.log("没有可用的无头浏览器（Playwright），预览格契约未检查"); process.exit(0) }
  for (const i of r.issues) console.log(`✗ ${i.rule} ${path.basename(i.file)}\n    ${i.message}`)
  console.log(`预览格契约：检查 ${r.checked} 个预览页，${r.issues.length ? `不通过 ${r.issues.length} 条` : "全部通过"}`)
  process.exit(r.issues.length ? 1 : 0)
}
if (cmd === "compare-v6") {
  const [legacy, source, report] = args.filter((a) => !a.startsWith("--"))
  const { compareV6 } = await import("../migrate/compare.ts")
  const { isStorybookWorkDir } = await import("../migrate/storybook.ts")
  const { compareStorybook } = await import("../migrate/compareStorybook.ts")
  // W14: Storybook / Tailwind work dirs compare against the captured combo pages; others against v6-baseline.json
  const r = isStorybookWorkDir(legacy) ? await compareStorybook(legacy, source, report) : await compareV6(legacy, source, path.join(source, "../v6-baseline.json"), report)
  if (!r) { console.log("没有可用的无头浏览器（Playwright），未做像素对比"); process.exit(0) }
  console.log(`组件 ${r.components}，组合 ${r.combos}，逐像素一致 ${r.same}`)
  for (const b of r.bad) console.log(`  ✗ ${b.id} ${b.key} ${b.status}${b.diff ? ` ${b.diff}px` : ""}`)
  process.exit(r.bad.length ? 1 : 0)
}
if (cmd === "migrate-v6" || cmd === "pack" || cmd === "export-v6" || cmd === "check-package") {
  const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
  const pos = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")))
  const packOpts = (report?: unknown) => ({
    converter: { name: opt("--converter") ?? "规范转化 Skill", version: opt("--converter-version") ?? "7.0.0" },
    sourceSpec: { name: opt("--spec") ?? "未填写", ...(opt("--spec-version") ? { version: opt("--spec-version") } : {}), via: opt("--via") ?? "规范 Skill 包" },
    ...(opt("--trace") ? { trace: opt("--trace") } : {}),
    ...(report ? { migrateReport: report as never } : {}),
  })
  if (cmd === "check-package") {
    const { dir, cleanup } = openPackage(pos[0])
    try {
      const c = checkPackage(dir)
      for (const i of c.rejected) console.log(`✗ ${i.code}  ${i.file}${i.path ? " " + i.path : ""}\n    ${i.message}`)
      const v = c.validation
      // 和后台导入检查、发布一样做浏览器渲染检查，问题在转化阶段就暴露
      const rendered = c.ok ? await renderChecks(loadSource(path.join(dir, "source")), loadSource(path.join(dir, "source")).components.map((x) => x.data)) : []
      for (const i of rendered) console.log(`${i.level === "error" ? "!" : "·"} ${i.code}  ${i.file}${i.path ? " " + i.path : ""}\n    ${i.message}`)
      const errs = (v?.errors.length ?? 0) + rendered.filter((i) => i.level === "error").length
      const warns = (v?.warnings.length ?? 0) + rendered.filter((i) => i.level !== "error").length
      console.log(c.ok ? `可以导入：${c.manifest!.system.name}，${c.manifest!.components.length} 个组件；待修复 ${errs} 个，提醒 ${warns} 个${rendered.some((i) => i.code === "RENDER_SKIPPED") ? "（渲染检查未做：没有可用的浏览器）" : ""}` : "不能导入")
      process.exit(c.ok ? 0 : 1)
    } finally { cleanup() }
  }
  if (cmd === "migrate-v6") {
    const r = migrateV6(pos[0], pos[1], opt("--proto"), { specName: opt("--spec") }) as { exceptions?: unknown[]; tokensAdded?: string[] }
    console.log(`迁移完成：${pos[1]}；源规范写死的尺寸原样保留，例外 ${r.exceptions?.length ?? 0} 条（见 ${path.join(pos[1], "../migrate-report.json")}）`)
    process.exit(0)
  }
  if (cmd === "pack") {
    const { manifest, result } = writePackage(pos[0], pos[1], packOpts())
    console.log(`导入包：${pos[1]}（${manifest.components.length} 个组件，内容哈希 ${manifest.contentHash}，自检 ${result.ok ? "通过" : `${result.errors.length} 个待修复`}）`)
    process.exit(0)
  }
  if (cmd === "export-v6") {
    const work = mkdtempSync(path.join(os.tmpdir(), "dskit-export-"))
    try {
      const report = migrateV6(pos[0], path.join(work, "source"), opt("--proto"), { specName: opt("--spec") })
      const { manifest, result } = writePackage(path.join(work, "source"), pos[1], packOpts(report))
      console.log(`导入包：${pos[1]}（${manifest.components.length} 个组件、${manifest.patterns.length} 个 Pattern，内容哈希 ${manifest.contentHash}）`)
      console.log(`自检：${result.ok ? "通过" : "不通过"}，错误 ${result.errors.length} 个、提醒 ${result.warnings.length} 个；详见 导入报告.md`)
      process.exit(result.errors.length ? 1 : 0)
    } finally { rmSync(work, { recursive: true, force: true }) }
  }
}
if (cmd === "store" || cmd === "serve") {
  const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
  const pos = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--") && !["--confirm", "--allow-unchanged"].includes(args[i - 1])))
  const print = (x: unknown) => console.log(JSON.stringify(x, null, 2))
  try {
    if (cmd === "serve") {
      const s = await startService({ store: opt("--store")!, role: (opt("--role") ?? "octo") as Role, port: opt("--port") ? Number(opt("--port")) : 0, token: opt("--token") ?? process.env.DS_TOKEN, by: opt("--by") })
      print({ url: s.url, token: s.token, role: opt("--role") ?? "octo", store: opt("--store") })
      await new Promise(() => {})
    }
    const [sub, root, ...rest] = pos
    const role: Role = sub === "import" || sub === "import-package" ? "admin" : "octo"
    const st = new Store(root, role, process.env.USER ?? role)
    if (sub === "status") print(rest[0] ? st.getSystem(rest[0]) : st.listSystems())
    else if (sub === "import") print(await st.importSource(rest[0], rest[1], { confirm: args.includes("--confirm") }))
    else if (sub === "import-package") print(await st.importPackage(rest[0], { confirm: args.includes("--confirm") }))
    else if (sub === "get") print(st.getSource(rest[0], rest[1] as SourceKind, rest[2]))
    else if (sub === "put") {
      const f = opt("--file")!
      const raw = readText(f, "utf8")
      const r = await st.putSource(rest[0], rest[1] as SourceKind, rest[2], f.endsWith(".json") ? JSON.parse(raw) : raw, Number(opt("--rev")), opt("--summary"))
      print(r)
      process.exit(r.written ? 0 : 1)
    } else if (sub === "preview") print(await st.preview(rest[0], opt("--only")?.split(",")))
    else if (sub === "publish") print(await st.publish(rest[0], { note: opt("--note") ?? "", version: opt("--version"), allowUnchanged: args.includes("--allow-unchanged") }))
    else if (sub === "rollback") print(await st.rollback(rest[0], rest[1]))
    else if (sub === "resolve") print(await st.resolve(rest[0], rest[1]))
    else if (sub === "upgrade") print(await st.upgrade(rest[0], rest[1]))
    else if (sub === "pending") print(st.pendingList(rest[0]).map((p) => ({ id: p.id, by: p.by, at: p.at, kind: p.kind, key: p.key, summary: p.summary })))
    else if (sub === "diff") print(st.pendingDiff(rest[0], rest[1]))
    else if (sub === "accept") {
      const r = await st.acceptPending(rest[0], rest[1])
      print(r)
      process.exit(r.written ? 0 : 1)
    } else if (sub === "reject") print(await st.rejectPending(rest[0], rest[1]))
    else { console.log(usage); process.exit(2) }
    process.exit(0)
  } catch (e) {
    if (e instanceof DsError) { print({ ok: false, code: e.code, message: e.message, detail: e.detail }); process.exit(1) }
    throw e
  }
}
console.log(usage)
process.exit(cmd ? 2 : 0)
