// 不依赖系统 zip 命令的最小 zip 写入：deflate 压缩，固定时间戳（同样的内容打出同样的包）。
// 用途：后台把发布版本的 Agent 包打成 Skill zip 供下载（内网 Octo 按 zip 链接安装 Skill）。
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { deflateRawSync } from "node:zlib"

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
export function crc32(buf: Uint8Array) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** 2020-01-01 00:00（DOS 时间格式），让同一内容的包字节一致 */
const DOS_TIME = 0
const DOS_DATE = ((2020 - 1980) << 9) | (1 << 5) | 1

/** 把若干文件（相对路径 → 内容）打成 zip。路径用 / 分隔，按字典序写入。 */
export function zipFiles(files: Map<string, Uint8Array> | Record<string, Uint8Array | string>): Buffer {
  const entries = (files instanceof Map ? [...files] : Object.entries(files))
    .map(([name, data]) => [name.split(path.sep).join("/"), typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, "utf8")
    const deflated = deflateRawSync(data)
    const stored = deflated.length >= data.length
    const body = stored ? data : deflated
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6) // 文件名是 UTF-8
    local.writeUInt16LE(stored ? 0 : 8, 8)
    local.writeUInt16LE(DOS_TIME, 10)
    local.writeUInt16LE(DOS_DATE, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    locals.push(local, nameBuf, body)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    // 创建系统标成 Unix（0x03）：标成 MS-DOS 时 macOS 自带的 unzip 6.00 会把文件名按 DOS 编码转换，中文名解不开
    central.writeUInt16LE(0x0314, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(stored ? 0 : 8, 10)
    central.writeUInt16LE(DOS_TIME, 12)
    central.writeUInt16LE(DOS_DATE, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38) // 外部属性：普通文件 rw-r--r--
    central.writeUInt32LE(offset, 42)
    centrals.push(central, nameBuf)
    offset += 30 + nameBuf.length + body.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

/** 读出一个目录下的所有文件（相对路径 → 内容），可加一层顶层目录名。 */
export function readTree(dir: string, prefix = ""): Map<string, Buffer> {
  const out = new Map<string, Buffer>()
  const walk = (rel: string) => {
    for (const name of readdirSync(path.join(dir, rel))) {
      const r = rel ? `${rel}/${name}` : name
      if (statSync(path.join(dir, r)).isDirectory()) walk(r)
      else out.set(prefix ? `${prefix}/${r}` : r, readFileSync(path.join(dir, r)))
    }
  }
  walk("")
  return out
}

/** 目录打成 zip；top 给出时所有文件放在 top/ 下（Skill 包解开就是 <skill 名>/SKILL.md）。 */
export const zipDir = (dir: string, top = "") => zipFiles(readTree(dir, top))
