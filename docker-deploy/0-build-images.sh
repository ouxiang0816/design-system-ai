#!/bin/sh
# 构建后台镜像 ds-server（设计系统页、管理台、Skill 下载共用这一个后端；12-09 起不再有单独的 ds-admin-server）。在交付包的 7-Docker部署 目录里运行；源码在 ../2-底座/。
# 管理台网页不构建镜像：用 ../2-底座/admin-console/packages/{admin,portal}/dist（已构建好的静态文件）+ 官方 nginx 镜像，见 3-start-admin-web.sh。
. "$(dirname "$0")/common.sh"
SRC="$HERE/../2-底座"
export DOCKER_BUILDKIT=0
docker build -t "$SERVER_IMAGE" \
  --build-arg NODE_IMAGE="$NODE_IMAGE" --build-arg NPM_REGISTRY="$NPM_REGISTRY" --build-arg APK_MIRROR="$APK_MIRROR" \
  "$SRC/ds-server"
docker images | grep -E "$(echo "$SERVER_IMAGE" | sed 's/:.*//')"
