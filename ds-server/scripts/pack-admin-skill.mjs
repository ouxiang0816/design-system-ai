#!/usr/bin/env node
// 打「设计系统管理」Skill 成品包（随 Octo 发版内置，不再由后台动态下载）。
// 包里是 resources/admin-skill/ 的全部文件，加一份写死后台地址的 config.json；顶层目录就是 Skill 名「设计系统管理」。
// 用法：node scripts/pack-admin-skill.mjs [后台地址] [输出文件]
//   后台地址  默认 https://octo-beta.hdesign.huawei.com/design-system-server（含接口前缀）；装好后仍可用环境变量 OCTO_DS_SERVER_URL 覆盖
//   输出文件  默认 ./设计系统管理.zip
import { existsSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const SKILL = "设计系统管理"
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const server = String(process.argv[2] || "https://octo-beta.hdesign.huawei.com/design-system-server").replace(/\/+$/, "")
const outFile = resolve(process.argv[3] || `${SKILL}.zip`)
if (!/^https?:\/\/[^/]+/.test(server)) throw new Error(`后台地址不对：${server}`)
const src = join(root, "resources", "admin-skill")
if (!existsSync(join(src, "SKILL.md"))) throw new Error(`找不到 ${src}/SKILL.md`)

const kit = await import(pathToFileURL(join(root, "resources", "design-system-kit", "v2", "ds-kit-lib.mjs")).href)
const files = {}
for (const [rel, bytes] of kit.readTree(src)) files[`${SKILL}/${rel}`] = bytes
files[`${SKILL}/config.json`] = JSON.stringify({ server }, null, 2) + "\n"
writeFileSync(outFile, kit.zipFiles(files))
console.log(`已生成 ${outFile}（后台地址 ${server}，${Object.keys(files).length} 个文件）`)
