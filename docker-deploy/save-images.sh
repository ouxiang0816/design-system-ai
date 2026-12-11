#!/bin/sh
# 内网构建机拉不到镜像、装不了系统包时：在能联网的机器上构建好，导出成文件，拷进内网后 docker load -i。
# 导出：依赖镜像（内网要重新构建后台镜像时，0-build-images.sh 直接基于它，不用联网装系统包）、后台镜像、nginx、MySQL。
# 注意 CPU 架构要和内网服务器一致（一般是 x86_64 / amd64）：在 Apple 芯片的 Mac 上构建的是 arm64，内网用不了。
. "$(dirname "$0")/common.sh"
OUT="${1:-$HERE/images}"; mkdir -p "$OUT"
docker image inspect "$NGINX_IMAGE" >/dev/null 2>&1 || docker pull "$NGINX_IMAGE"
for img in "$SERVER_DEPS_IMAGE" "$SERVER_IMAGE" "$NGINX_IMAGE" "$MYSQL_IMAGE"; do
  [ -n "$img" ] || continue
  arch=$(docker image inspect -f '{{.Architecture}}' "$img" 2>/dev/null || echo "?")
  [ "$arch" = "amd64" ] || echo "注意：$img 的架构是 $arch，不是 amd64（x86_64），内网 x86_64 服务器加载后跑不了" >&2
  f="$OUT/$(echo "$img" | tr '/:' '__').tar"
  echo "导出 $img → $f"; docker save -o "$f" "$img"
done
echo "内网里：for f in images/*.tar; do docker load -i \$f; done"
