#!/bin/sh
# 内网构建机拉不到基础镜像时：在能联网的机器上构建好，导出成文件，拷进内网后 docker load -i。
# 注意 CPU 架构要和内网服务器一致（一般是 x86_64 / amd64）。管理台网页用的 nginx 镜像也一起导出。
. "$(dirname "$0")/common.sh"
OUT="${1:-$HERE/images}"; mkdir -p "$OUT"
docker image inspect "$NGINX_IMAGE" >/dev/null 2>&1 || docker pull "$NGINX_IMAGE"
for img in "$SERVER_IMAGE" "$NGINX_IMAGE" "$MYSQL_IMAGE"; do
  f="$OUT/$(echo "$img" | tr '/:' '__').tar"
  echo "导出 $img → $f"; docker save -o "$f" "$img"
done
echo "内网里：for f in images/*.tar; do docker load -i \$f; done"
