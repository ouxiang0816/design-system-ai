// 预览打点：每次有人打开设计系统网站记一次，详情页头部显示「预览 N 次」。
// 正式环境存在 MySQL 的 ds_view 表（每次一行：谁、哪个设计系统、什么时候），预览数 = 行数，以后要按人、按时间统计也能查。
// 不接 MySQL 时（仅联调）记在数据目录的 stats/views.log（每行一条 JSON），启动时读一遍算出总数。
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { MysqlStore } from "./mysql-store"

export type ViewStats = {
  record(systemId: string, employeeId: string): Promise<number>
  counts(): Promise<Record<string, number>>
}

export function mysqlViewStats(db: MysqlStore): ViewStats {
  return { record: (id, by) => db.recordView(id, by), counts: () => db.viewCounts() }
}

export function fileViewStats(dataDir: string): ViewStats {
  const dir = join(dataDir, "stats")
  const file = join(dir, "views.log")
  const counts: Record<string, number> = {}
  if (existsSync(file))
    for (const line of readFileSync(file, "utf8").split("\n")) {
      try {
        const id = (JSON.parse(line) as { system?: string }).system
        if (id) counts[id] = (counts[id] ?? 0) + 1
      } catch {
        // 写到一半的行跳过
      }
    }
  return {
    async record(id, by) {
      mkdirSync(dir, { recursive: true })
      appendFileSync(file, JSON.stringify({ system: id, by, at: new Date().toISOString() }) + "\n")
      counts[id] = (counts[id] ?? 0) + 1
      return counts[id]
    },
    async counts() {
      return { ...counts }
    },
  }
}
