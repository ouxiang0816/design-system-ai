# 设计系统后台服务（ds-server）镜像
# 兼容 Docker 18.09：只用经典构建器支持的语法（多阶段、FROM 前的 ARG），不用 BuildKit 专有写法。
#
# 构建（在本目录）：
#   docker build -t octo-ds-server:2.0 .
# 内网镜像源（按需传入）：
#   --build-arg NODE_IMAGE=<内网仓库>/node:22-alpine      （也可以是 Debian 版，如 node:20 / node:20-bookworm-slim，见下）
#   --build-arg NPM_REGISTRY=http://<内网 npm 源>/
#   --build-arg APK_MIRROR=http://<内网 Alpine 源>        （Alpine 基础镜像：替换 dl-cdn.alpinelinux.org/alpine）
#   --build-arg APT_MIRROR=http://<内网 Debian 源>        （Debian 基础镜像：替换 deb.debian.org 和 security.debian.org，
#                                                          源下面要有 /debian 和 /debian-security 两个目录）
#   --build-arg CHROMIUM=apk|none                         （发布前的渲染检查要用无头浏览器，默认装系统的 chromium；none 不装）
#
# 基础镜像 Alpine 和 Debian 都支持，构建时自动识别（有 apk 走 Alpine，有 apt-get 走 Debian），其余步骤一样。
# Alpine：用 musl，在 Docker 18.09 上也能构建。
# Debian：bookworm 起的新 glibc 会用 clone3 等系统调用，Docker 20.10.10 以前的默认 seccomp 规则会拦截（构建时 node/apt 报
#   "无法创建线程"），所以 Debian 版要求 Docker ≥ 20.10.10；Debian 11（bullseye）glibc 较旧，不受影响。

ARG NODE_IMAGE=node:22-alpine

# ---------------------------------------------------------------- 1. 打包源码
FROM ${NODE_IMAGE} AS build
ARG NPM_REGISTRY=
WORKDIR /src
COPY package.json package-lock.json ./
RUN if [ -n "$NPM_REGISTRY" ]; then npm config set registry "$NPM_REGISTRY"; fi \
 && npm ci --no-audit --no-fund
COPY src ./src
RUN npm run bundle \
 && npm prune --omit=dev --no-audit --no-fund

# ---------------------------------------------------------------- 2. 运行环境
FROM ${NODE_IMAGE}
ARG APK_MIRROR=
ARG APT_MIRROR=
ARG CHROMIUM=apk
# Alpine：Docker 18.09 的默认 seccomp 拦截新版 apk 设置 chrome-sandbox 的特殊权限（setuid），apk 报 1 个错但软件包都已装好；
#   18.09 构建时又不支持 --security-opt。渲染检查不用 chrome-sandbox（无头浏览器关着沙箱），所以只要软件包都装上就继续。
# Debian：同样的软件换成 Debian 的包名；降权工具 Alpine 用 su-exec、Debian 用 gosu（入口脚本自动选）。
# tini 在 Alpine 是 /sbin/tini、Debian 是 /usr/bin/tini：统一链接到 /sbin/tini（ENTRYPOINT 用它）。
RUN set -eux; \
    if command -v apk >/dev/null 2>&1; then \
      if [ -n "$APK_MIRROR" ]; then sed -i "s#https\?://dl-cdn.alpinelinux.org/alpine#${APK_MIRROR}#g" /etc/apk/repositories; fi; \
      pkgs="python3 font-noto-cjk font-noto-emoji ca-certificates tini su-exec tzdata"; \
      if [ "$CHROMIUM" != "none" ]; then pkgs="$pkgs chromium"; fi; \
      apk add --no-cache $pkgs || [ "$(apk info -e $pkgs | wc -l)" -eq "$(echo $pkgs | wc -w)" ]; \
    elif command -v apt-get >/dev/null 2>&1; then \
      if [ -n "$APT_MIRROR" ]; then \
        for f in /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; do \
          if [ -f "$f" ]; then sed -i "s#https\?://\(deb\|security\)\.debian\.org#${APT_MIRROR}#g" "$f"; fi; \
        done; \
      fi; \
      pkgs="python3 fonts-noto-cjk fonts-noto-color-emoji ca-certificates tini gosu tzdata"; \
      if [ "$CHROMIUM" != "none" ]; then pkgs="$pkgs chromium"; fi; \
      apt-get update; \
      DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends $pkgs; \
      rm -rf /var/lib/apt/lists/*; \
    else \
      echo "不认识的基础镜像（既没有 apk 也没有 apt-get）：NODE_IMAGE 请用 node 的 alpine 或 debian 版" >&2; exit 1; \
    fi; \
    [ -x /sbin/tini ] || ln -s "$(command -v tini)" /sbin/tini; \
    id node

WORKDIR /app
COPY --from=build /src/node_modules ./node_modules
COPY --from=build /src/dist ./dist
COPY --from=build /src/package.json ./package.json
COPY resources ./resources
COPY docker/config.json /app/config.json
COPY docker/entrypoint.sh /usr/local/bin/ds-entrypoint
# 后台进程以 node 用户运行：源码里的文件权限可能只有所有者可读（从别的电脑拷来、解压后常见），统一放开读权限
RUN chmod 755 /usr/local/bin/ds-entrypoint && chmod -R a+rX /app

# 工具包从 /data/ds-kit 加载，要从 /app/node_modules 找到 playwright-core（工作目录 + NODE_PATH）
ENV NODE_ENV=production \
    NODE_PATH=/app/node_modules \
    TZ=Asia/Shanghai \
    DS_SERVER_CONFIG=/app/config.json \
    DS_HOST=0.0.0.0 \
    DS_PORT=4390 \
    DS_DATA_DIR=/data

EXPOSE 4390
VOLUME ["/data"]
ENTRYPOINT ["/sbin/tini", "--", "/usr/local/bin/ds-entrypoint"]
CMD ["node", "/app/dist/ds-server.mjs"]
