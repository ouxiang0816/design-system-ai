#!/bin/sh
# 构建后台镜像 ds-server（设计系统页、管理台、Skill 下载共用这一个后端；12-09 起不再有单独的 ds-admin-server）。在仓库的 docker-deploy 目录里运行；源码就在同一仓库：../ds-server（可用 DS_SERVER_SRC 覆盖）。
# 管理台网页不构建镜像：用 ../admin-console/packages/{admin,portal}/dist（已构建好的静态文件）+ 官方 nginx 镜像，见 3-start-admin-web.sh。
#
# 分两步：
#   1. 依赖镜像 SERVER_DEPS_IMAGE（node 基础镜像 + chromium、字体等系统包，ds-server/Dockerfile.deps）：要装系统包，得能联网。
#      本机已有就跳过（内网里是 docker load 进来的）；没有就在这里构建，内网里构建不了会失败，按提示先在外网构建再导入。
#   2. 后台镜像 SERVER_IMAGE（ds-server/Dockerfile）：基于依赖镜像，只跑 npm ci / 打包，不执行 apk / apt-get，只要 npm 源。
. "$(dirname "$0")/common.sh"
SRC="${DS_SERVER_SRC:-$HERE/../ds-server}"
[ -f "$SRC/Dockerfile" ] || { echo "找不到 $SRC/Dockerfile（后台源码目录，默认是仓库里的 ds-server；目录不同就在 deploy.env 设 DS_SERVER_SRC）" >&2; exit 1; }
: "${SERVER_DEPS_IMAGE:?deploy.env 里没有 SERVER_DEPS_IMAGE（依赖镜像，例如 octo-ds-server-deps:1.0），参考 deploy.env.example 补上}"
export DOCKER_BUILDKIT=0

# ---- 1. 依赖镜像 ----
if docker image inspect "$SERVER_DEPS_IMAGE" >/dev/null 2>&1; then
  echo "依赖镜像 $SERVER_DEPS_IMAGE 已存在，跳过构建（系统包清单或 NODE_IMAGE 变了：升版本号后重新构建）"
  built_on=$(docker image inspect -f '{{ index .Config.Labels "octo.ds-server-deps.node-image" }}' "$SERVER_DEPS_IMAGE" 2>/dev/null || true)
  if [ -n "$built_on" ] && [ -n "${NODE_IMAGE:-}" ] && [ "$built_on" != "$NODE_IMAGE" ]; then
    echo "提示：依赖镜像基于 $built_on，和 deploy.env 的 NODE_IMAGE=$NODE_IMAGE 不同。后台镜像用的是依赖镜像里的 node；要换 node 版本请重建依赖镜像。" >&2
  fi
else
  echo "本机没有依赖镜像 $SERVER_DEPS_IMAGE，现在构建（要从 apk/apt 源下载系统包，需要能联网）……"
  if ! docker build -f "$SRC/Dockerfile.deps" -t "$SERVER_DEPS_IMAGE" \
      --build-arg NODE_IMAGE="${NODE_IMAGE:-node:22-alpine}" \
      --build-arg APK_MIRROR="${APK_MIRROR:-}" --build-arg APT_MIRROR="${APT_MIRROR:-}" \
      "$SRC"; then
    echo "依赖镜像构建失败。内网机器装不了系统包时：在能联网的机器上运行本脚本（或 docker build -f ds-server/Dockerfile.deps），" >&2
    echo "再用 save-images.sh 导出、拷进内网 docker load -i，然后重新运行本脚本。" >&2
    exit 1
  fi
fi

# ---- 2. 后台镜像 ----
docker build -t "$SERVER_IMAGE" \
  --build-arg DEPS_IMAGE="$SERVER_DEPS_IMAGE" --build-arg NPM_REGISTRY="${NPM_REGISTRY:-}" \
  "$SRC"
docker images | grep -E "$(echo "$SERVER_IMAGE" | sed 's/:.*//')"
