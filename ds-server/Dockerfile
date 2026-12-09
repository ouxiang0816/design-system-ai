# 设计系统后台服务（ds-server）镜像
# 兼容 Docker 18.09：只用经典构建器支持的语法（多阶段、FROM 前的 ARG），不用 BuildKit 专有写法。
#
# 构建（在本目录）：
#   docker build -t octo-ds-server:2.0 .
# 内网镜像源（按需传入）：
#   --build-arg NODE_IMAGE=<内网仓库>/node:22-alpine
#   --build-arg NPM_REGISTRY=http://<内网 npm 源>/
#   --build-arg APK_MIRROR=http://<内网 Alpine 源>        （替换 dl-cdn.alpinelinux.org）
#   --build-arg CHROMIUM=apk|none                         （发布前的渲染检查要用无头浏览器，默认装 Alpine 的 chromium）
#
# 为什么用 Alpine：Docker 18.09 的默认 seccomp 规则不认识新版 glibc 用到的 clone3 等系统调用，
# 在旧 Docker 上跑新的 Debian/Ubuntu 镜像会出现"无法创建线程"之类的错误；而还用旧 glibc 的 Debian 11 已停止维护、软件源里的包会下架。
# Alpine 用 musl，没有这个问题，软件源也在维护。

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
ARG CHROMIUM=apk
# Docker 18.09 的默认 seccomp 拦截新版 apk 设置 chrome-sandbox 的特殊权限（setuid），apk 报 1 个错但软件包都已装好；
# 18.09 构建时又不支持 --security-opt。渲染检查不用 chrome-sandbox（无头浏览器关着沙箱），所以只要软件包都装上就继续。
RUN set -eux; \
    if [ -n "$APK_MIRROR" ]; then sed -i "s#https\?://dl-cdn.alpinelinux.org/alpine#${APK_MIRROR}#g" /etc/apk/repositories; fi; \
    pkgs="python3 font-noto-cjk font-noto-emoji ca-certificates tini su-exec tzdata"; \
    if [ "$CHROMIUM" = "apk" ]; then pkgs="$pkgs chromium"; fi; \
    apk add --no-cache $pkgs || [ "$(apk info -e $pkgs | wc -l)" -eq "$(echo $pkgs | wc -w)" ]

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
