#!/usr/bin/env node
// __NAME__ 设计系统命令行：生成页面时只运行这些命令，不读本包的样式、脚本和组件目录。
//   node ds.mjs init <产物目录> <骨架|none> <页面名>   放好样式和交互脚本，按骨架建页面（页面已存在时只更新样式）
//   node ds.mjs snippet <组件> [关键词] <组件> …        取组件的用法和片段，可一次取多个；关键词跟在组件后面，取它的指定类型 / 状态
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const D = __DATA__
const PKG = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const [cmd, ...args] = process.argv.slice(2)
const die = (m) => { console.error(m); process.exit(1) }
const HOVER = "悬停：设计系统没有定义（页面里能点的元素按 SKILL.md「设计系统没定义的悬停反馈」补）"
const read = (p) => readFileSync(path.join(PKG, p), "utf8")
// 12-21：逐个文件比内容，任何一个 CSS / JS 和本包不同就换成本包的。
// 以前只比 tokens.css 第一行（设计系统 + 版本），工具包修了交互脚本而版本号没变时，已有页面拿不到新脚本
function assets(dir) {
  const out = path.join(dir, D.assetDir)
  mkdirSync(out, { recursive: true })
  const changed = []
  for (const f of D.files) {
    const to = path.join(out, path.basename(f)), from = path.join(PKG, f)
    if (existsSync(to) && readFileSync(to).equals(readFileSync(from))) continue
    copyFileSync(from, to)
    changed.push(path.basename(f))
  }
  return { out, fresh: !changed.length, changed }
}

function contentArea(html) {
  const lines = html.split("\n")
  const a = lines.findIndex((l) => l.includes(D.contentStart)), b = lines.findIndex((l) => l.includes(D.contentEnd))
  return a < 0 || b < a ? "" : `内容区：第 ${a + 1}–${b + 1} 行，原文如下（第 1 次 edit 整段替换它）：\n\n${lines.slice(a, b + 1).join("\n")}`
}

if (cmd === "init") {
  const [dir, pattern = "none", name = "page"] = args
  if (!dir) die("用法：node ds.mjs init <产物目录> <骨架|none> <页面名>")
  const { out, fresh, changed } = assets(dir)
  const page = path.join(dir, `${name.replace(/\.html$/, "")}.html`)
  const note = `样式和交互脚本：${out}/（${fresh ? "已是最新版本" : `已更新到 ${D.version}：${changed.join("、")}`}）`
  if (existsSync(page)) { console.log(`页面已存在：${page}\n${note}\n直接 edit 这个文件，不要重建。`); process.exit(0) }
  const head = [...D.files.filter((f) => f.endsWith(".css")).map((f) => `<link rel="stylesheet" href="${D.assetDir}/${path.basename(f)}">`),
    ...D.files.filter((f) => f.endsWith(".js")).map((f) => `<script src="${D.assetDir}/${path.basename(f)}" defer></script>`)].join("\n")
  let html
  if (pattern !== "none") {
    if (!D.patterns.includes(pattern)) die(`没有骨架「${pattern}」。可用：${D.patterns.join(" ") || "（无）"}；没有合适的写 none`)
    html = read(`patterns/${pattern}/template.html`).replace(/\.\.\/\.\.\/(tokens|layout|components)\//g, `${D.assetDir}/`)
  } else {
    html = `<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>${name}</title>\n${head}\n</head>\n<body class="${D.rootClass}" style="margin:0">\n${D.contentStart}\n${D.contentEnd}\n</body>\n</html>\n`
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(page, html)
  console.log(`页面：${page}\n${note}\n${contentArea(html)}`)
} else if (cmd === "snippet") {
  const byName = new Map(D.components.flatMap((c) => [[c.en.toLowerCase(), c], [c.zh, c]]))
  // 关键词跟在它要找的组件后面：snippet Table 斑马纹 Pagination Button 次要
  // 一个参数里带空格（"Button 次要"）也按词拆开；不认识的组件名只提示，不影响其他组件
  const reqs = [], unknown = []
  for (const a of args.flatMap((x) => x.split(/\s+/)).filter(Boolean)) {
    const c = byName.get(a.toLowerCase()) ?? byName.get(a)
    if (c) reqs.push({ c, kws: [] })
    else if (reqs.length) reqs[reqs.length - 1].kws.push(a)
    else unknown.push(a)
  }
  if (unknown.length) console.log(`没有组件「${unknown.join(" ")}」（本设计系统没有就用已有组件和排版积木拼）。可用：${D.components.map((x) => x.en).join(" ")}\n`)
  if (!reqs.length) die(unknown.length ? "没有可取的组件。" : `用法：node ds.mjs snippet <组件英文名> [关键词] <组件英文名> …。可用：${D.components.map((x) => x.en).join(" ")}`)
  const frozen = D.frozen.length ? new RegExp(`class="[^"]*(?<![\\w-])(${D.frozen.join("|")})(?![\\w-])`) : null
  for (const { c, kws } of reqs) {
    const md = read(`components/${c.en}/README.md`)
    // 定格展示态（预览里的悬停 / 按下 / 聚焦）不给页面用：真实页面由样式自动处理
    const secs = [...read(`components/${c.en}/snippets.html`).matchAll(/<section id="([^"]+)"[^>]*>\s*<h3>([^<]*)<\/h3>\s*<!-- 片段开始 -->\s*([\s\S]*?)\s*<!-- 片段结束 -->/g)]
      .map((m) => ({ id: m[1], title: m[2], html: m[3] })).filter((s) => !frozen?.test(s.html))
    console.log(`===== ${c.en} ${c.zh} =====`)
    // 每个关键词各找各的（Button 次要 文字 危险 → 三种按钮），标题和关键词互相包含就算命中
    const match = (k, s) => { const t = s.title.toLowerCase(), q = k.toLowerCase(); return t.includes(q) || q.includes(t) || s.id.toLowerCase().includes(q) }
    const titles = secs.length > 1 ? `其他类型 / 状态（snippet ${c.en} <关键词>）：${secs.map((s) => s.title).join("；")}` : ""
    if (kws.length) {
      const hit = [...new Set(kws.flatMap((k) => secs.filter((s) => match(k, s)).slice(0, 2)))]
      const miss = kws.filter((k) => !secs.some((s) => match(k, s)))
      for (const s of hit.slice(0, 6)) console.log(`<!-- ${s.title} -->\n${s.html}\n`)
      if (miss.length) console.log(`没有「${miss.join(" ")}」这种类型。${hit.length ? titles : "下面是默认用法和全部类型。"}\n`)
      if (hit.length) { if (!c.hover) console.log(HOVER + "\n"); continue }
    }
    const sec = (title) => (md.match(new RegExp(`^## ${title}\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m"))?.[1] ?? "").trim()
    const def = md.match(/```html\n([\s\S]*?)\n```/)?.[1] ?? secs[0]?.html ?? ""
    console.log([c.summary + (c.hover ? "" : "\n" + HOVER), sec("怎么用") && `用法：\n${sec("怎么用")}`, sec("不要") && `不要：\n${sec("不要")}`, `默认片段：\n${def}`, titles].filter(Boolean).join("\n\n") + "\n")
  }
} else {
  die("用法：node ds.mjs init <产物目录> <骨架|none> <页面名> | node ds.mjs snippet <组件…> [关键词]")
}
