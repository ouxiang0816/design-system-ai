import { expect, test } from "bun:test"
import { parsePixsoLink } from "../src/server"

// 默认允许的域名（和 server.ts 的默认值一致）
const hosts = /^(?:(?:[a-z0-9-]+\.)*pixso\.(cn|net)|octo-(?:cd2|v2beta)\.hdesign\.huawei\.com)$/

test("组件库拼出的正式链接（带 /app 前缀）能解析出 fileKey 和 item-id", () => {
  expect(parsePixsoLink("https://octo-cd2.hdesign.huawei.com/app/design/8mM_mVuB2jY7d4T0oqFCTg?item-id=222:144", hosts))
    .toMatchObject({ fileKey: "8mM_mVuB2jY7d4T0oqFCTg", nodeId: "222:144" })
  expect(parsePixsoLink("https://octo-v2beta.hdesign.huawei.com/app/design/abc?item-id=1:2", hosts)).toMatchObject({ fileKey: "abc", nodeId: "1:2" })
})

test("http 链接默认拒绝，打开 allowHttp 才放行（本地联调 http://localhost:3667）", () => {
  const local = /^(localhost|octo-cd2\.hdesign\.huawei\.com)$/
  expect(() => parsePixsoLink("http://localhost:3667/design/8mM?item-id=222:144", local)).toThrow()
  expect(parsePixsoLink("http://localhost:3667/design/8mM?item-id=222:144", local, true)).toMatchObject({ fileKey: "8mM", nodeId: "222:144" })
  // 放行 http 也不放行不在白名单里的域名
  expect(() => parsePixsoLink("http://evil.example/design/8mM?item-id=1:1", local, true)).toThrow()
})
