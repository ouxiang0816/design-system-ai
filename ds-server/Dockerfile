# 设计系统后台服务（ds-server）镜像
# 兼容 Docker 18.09：只用经典构建器支持的语法（多阶段、FROM 前的 ARG），不用 BuildKit 专有写法。
#
# 构建时不执行任何系统包管理命令（不装系统包）：chromium、python3、中文/emoji 字体、ca-certificates、tini、su-exec/gosu 等系统包
# 预先装在「依赖镜像」里（同目录 Dockerfile.deps，在能联网的机器上构建，见那个文件开头），本镜像直接基于它构建。
# 构建本镜像只需要依赖镜像（本机已有或 docker load 进来）+ npm 源。
#
# 构建（在本目录）：
#   docker build -t octo-ds-server:2.0 --build-arg DEPS_IMAGE=octo-ds-server-deps:1.1 .
# 内网 npm 源（按需传入）：
#   --build-arg NPM_REGISTRY=http://<内网 npm 源>/
#
# 为什么不是「运行层 FROM node 基础镜像，再 COPY --from=依赖镜像 拷系统包」：chromium 依赖上百个 .so（nss、gtk、字体配置等），
# 逐个列路径容易漏、换发行版就要重列；整目录拷（/usr、/lib、/etc）又等于把整个镜像再存一遍，镜像大一倍，包管理数据库也对不上。
# 依赖镜像本身就是「node 基础镜像 + 系统包」，直接 FROM 它结果完全一样，系统包一个不缺，体积也不重复。
# 代价：依赖镜像和 node 基础镜像绑定，换 NODE_IMAGE 要重建依赖镜像（0-build-images.sh 会检查两者是否一致）。

ARG DEPS_IMAGE=octo-ds-server-deps:1.1

# ---------------------------------------------------------------- 1. 打包源码
# 也基于依赖镜像（同一个 node 版本），只跑 npm，不装系统包
FROM ${DEPS_IMAGE} AS build
ARG NPM_REGISTRY=
WORKDIR /src
COPY package.json package-lock.json ./
RUN if [ -n "$NPM_REGISTRY" ]; then npm config set registry "$NPM_REGISTRY"; fi \
 && npm ci --no-audit --no-fund
COPY src ./src
RUN npm run bundle \
 && npm prune --omit=dev --no-audit --no-fund

# ---------------------------------------------------------------- 2. 运行环境（系统包都在依赖镜像里）
FROM ${DEPS_IMAGE}
# 依赖镜像缺东西时在构建阶段就报出来，不要等到发布时渲染检查才失败
RUN set -e; [ -x /sbin/tini ]; command -v su-exec >/dev/null 2>&1 || command -v gosu >/dev/null 2>&1; \
    command -v unzip >/dev/null 2>&1 || { echo "依赖镜像里没有 unzip（管理台导入设计系统包要用），请用 octo-ds-server-deps:1.1 及以上" >&2; exit 1; }; \
    command -v python3 >/dev/null 2>&1 || { echo "依赖镜像里没有 python3（生成设计系统网站要用）" >&2; exit 1; }; \
    [ -x /usr/bin/chromium-browser ] || [ -x /usr/bin/chromium ] || echo "提示：依赖镜像里没有 chromium，发布前的渲染检查跑不了"; \
    id node

WORKDIR /app
COPY --from=build /src/node_modules ./node_modules
COPY --from=build /src/dist ./dist
COPY --from=build /src/package.json ./package.json
COPY resources ./resources
# 本机编辑引擎（编辑数据包里下发给 Octo）：用这次构建打出来的，和后台代码同一版本
COPY --from=build /src/resources/local-engine ./resources/local-engine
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
