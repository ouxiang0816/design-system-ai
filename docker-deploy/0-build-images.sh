#!/bin/sh
# 构建后台镜像 ds-server（设计系统页、管理台、Skill 下载共用这一个后端；12-09 起不再有单独的 ds-admin-server）。在仓库的 docker-deploy 目录里运行；源码就在同一仓库：../ds-server（可用 DS_SERVER_SRC 覆盖）。
# 管理台网页不构建镜像：用 ../admin-console/packages/{admin,portal}/dist（已构建好的静态文件）+ 官方 nginx 镜像，见 3-start-admin-web.sh。
. "$(dirname "$0")/common.sh"
SRC="${DS_SERVER_SRC:-$HERE/../ds-server}"
[ -f "$SRC/Dockerfile" ] || { echo "找不到 $SRC/Dockerfile（后台源码目录，默认是仓库里的 ds-server；目录不同就在 deploy.env 设 DS_SERVER_SRC）" >&2; exit 1; }
export DOCKER_BUILDKIT=0
docker build -t "$SERVER_IMAGE" \
  --build-arg NODE_IMAGE="$NODE_IMAGE" --build-arg NPM_REGISTRY="$NPM_REGISTRY" --build-arg APK_MIRROR="$APK_MIRROR" --build-arg APT_MIRROR="${APT_MIRROR:-}" \
  "$SRC"
docker images | grep -E "$(echo "$SERVER_IMAGE" | sed 's/:.*//')"
