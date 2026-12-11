#!/bin/sh
# 各脚本共用：读配置、建网络、生成容器的环境变量文件。
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ ! -f "$HERE/deploy.env" ]; then
  echo "缺少 $HERE/deploy.env：先 cp deploy.env.example deploy.env 并修改" >&2; exit 1
fi
set -a; . "$HERE/deploy.env"; set +a
NET=octo-ds
case "$MYSQL_PASSWORD$MYSQL_ROOT_PASSWORD" in *请修改*) echo "deploy.env 里的 MySQL 密码还没改" >&2; exit 1;; esac
if [ "${BIND_ADDR:-}" = "0.0.0.0" ]; then
  echo "BIND_ADDR=0.0.0.0 会让后台和管理台的明文 HTTP 端口对所有网卡开放，登录凭证可能被截获。" >&2
  echo "请改成 127.0.0.1（网关在本机）或网关能访问的内网网卡 IP；确实要这样做，设 ALLOW_PUBLIC_BIND=1 再运行。" >&2
  [ "${ALLOW_PUBLIC_BIND:-}" = "1" ] || exit 1
fi
mkdir -p "$BASE_DIR/data" "$BASE_DIR/conf"
docker network inspect "$NET" >/dev/null 2>&1 || docker network create "$NET" >/dev/null
# 先删掉同名旧容器（重跑脚本 = 更新/重启）
replace() { docker rm -f "$1" >/dev/null 2>&1 || true; }
# 写只有 root 能读的环境变量文件（避免密码出现在命令行和 docker inspect 的 Args 里）
envfile() { f="$BASE_DIR/conf/$1.env"; umask 077; cat > "$f"; echo "$f"; }
# 后台健康检查：用 node 自带的 fetch（Debian slim 版基础镜像里没有 wget）
server_healthz() {
  docker exec ds-server node -e "fetch('http://127.0.0.1:4390/design-system-server/healthz').then(r=>r.text().then(t=>{console.log(t);process.exit(r.ok?0:1)})).catch(()=>process.exit(1))"
}
