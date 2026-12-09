#!/bin/bash
# 内网迁移包：把打包好的工具包同步到后台 ds-server。先 bun run bundle。
# （12-09 方案 v3：Octo 不再随包带工具包，设计系统以 Skill zip 从 ds-server 下载，UXAI 不再同步）
#   ../resources/design-system-kit/v2   ds-server 运行时加载的打包版（12-09 起 ds-kit 源码放在 ds-server/ds-kit/）
# 转化 Skill（converter-skill-v8）是独立能力，自带一份工具包自己维护，不从这里同步；两边只靠导入包格式对接（12-09 用户定）。
set -e
K="$(cd "$(dirname "$0")/.." && pwd)"
for D in "$K/../resources/design-system-kit/v2"; do
  [ -d "$D" ] || { echo "跳过（不存在）：$D"; continue; }
  cp "$K/dist/ds-kit.mjs" "$D/"
  [ -f "$D/ds-kit-lib.mjs" ] && cp "$K/dist/ds-kit-lib.mjs" "$D/"
  rm -rf "$D/schema" "$D/templates" && cp -R "$K/schema" "$K/templates" "$D/"
  echo "已同步：$D"
done
