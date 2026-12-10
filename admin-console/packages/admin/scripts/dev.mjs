#!/usr/bin/env node
// 启动管理后台：先起 admin 角色的工具包服务（只监听本机），再起 Vite，Vite 把 /api 代理过去并带上令牌。
// 环境变量：
//   DS_STORE  设计系统仓库目录，默认 packages/admin/.ds-store（本地试用，不提交）
//   DS_KIT    工具包命令行（ds-kit.mjs），默认 ds-server/ds-kit/dist/ds-kit.mjs
//   DS_PORT   工具包服务端口，默认 4381
import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const store = process.env.DS_STORE ?? path.resolve(here, "../.ds-store")
const kit = process.env.DS_KIT ?? path.resolve(here, "../../../../ds-server/ds-kit/dist/ds-kit.mjs")
const port = Number(process.env.DS_PORT ?? 4381)
const token = randomBytes(16).toString("hex")

if (!existsSync(kit)) {
  console.error(`找不到工具包 ${kit}。先在 ds-server/ds-kit 里运行 bun run bundle，或用 DS_KIT 指定 ds-kit.mjs 的位置。`)
  process.exit(1)
}
mkdirSync(store, { recursive: true })

const service = spawn(process.execPath, [kit, "serve", "--store", store, "--role", "admin", "--port", String(port), "--token", token, "--by", os.userInfo().username], { stdio: ["ignore", "pipe", "inherit"] })
let vite
service.stdout.once("data", () => {
  console.log(`工具包服务（管理后台角色）：http://127.0.0.1:${port}，仓库：${store}`)
  vite = spawn(process.execPath, [[path.resolve(here, "../node_modules/vite/bin/vite.js"), path.resolve(here, "../../../node_modules/vite/bin/vite.js")].find((f) => existsSync(f)), ...process.argv.slice(2)], {
    stdio: "inherit",
    env: { ...process.env, DS_SERVICE_URL: `http://127.0.0.1:${port}`, DS_TOKEN: token },
  })
  vite.on("exit", (code) => { service.kill(); process.exit(code ?? 0) })
})
// 两个进程同生共死：任何一个退出都把另一个停掉，不留下没有工具包服务的 Vite（页面会全是 502）
service.on("exit", (code) => { console.error(`工具包服务已退出（${code}）`); vite?.kill(); process.exit(code ?? 1) })
const stop = () => { vite?.kill(); service.kill(); process.exit(0) }
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, stop)
