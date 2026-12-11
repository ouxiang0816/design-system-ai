#!/bin/sh
# 容器入口：准备数据目录权限，然后用普通用户 node 启动服务。
set -e
DATA="${DS_DATA_DIR:-/data}"
mkdir -p "$DATA"
# 装了系统 chromium 时告诉工具包浏览器在哪（可用 -e DS_KIT_CHROMIUM=... 覆盖）
if [ -z "$DS_KIT_CHROMIUM" ] && [ -x /usr/bin/chromium-browser ]; then export DS_KIT_CHROMIUM=/usr/bin/chromium-browser; fi
if [ -z "$DS_KIT_CHROMIUM" ] && [ -x /usr/bin/chromium ]; then export DS_KIT_CHROMIUM=/usr/bin/chromium; fi
# 降权工具：Alpine 镜像里是 su-exec，Debian 镜像里是 gosu（用法相同：工具 用户 命令…）
if command -v su-exec >/dev/null 2>&1; then RUNAS=su-exec; else RUNAS=gosu; fi
if [ "$(id -u)" = "0" ]; then
  # 挂载的宿主机目录归属不是 node 时改过来（只在第一次或归属变了时做）
  if [ "$(stat -c %u "$DATA")" != "$(id -u node)" ]; then
    echo "[entrypoint] 把 $DATA 的归属改为 node 用户"
    chown -R node:node "$DATA" || echo "[entrypoint] 改归属失败"
  fi
  # 有些挂载（NFS 的 root_squash、macOS 的共享目录等）改不了归属：确认 node 用户真能写，写不了就用 root 运行并提示
  if $RUNAS node sh -c "touch '$DATA/.write-test' && rm -f '$DATA/.write-test'" 2>/dev/null; then
    exec $RUNAS node "$@"
  fi
  echo "[entrypoint] 警告：node 用户写不了 $DATA（挂载目录不允许改归属），改用 root 运行。建议把宿主机目录归属改成 uid 1000。"
  exec "$@"
fi
exec "$@"
