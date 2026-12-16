#!/bin/sh
# 起管理台网页（官方 nginx 镜像，不构建镜像）：托管已构建好的两个网页（管理台 /designAssets/designSystemAdmin/、设计系统页 /designAssets/designSystem/，入口都是 index.html），/design-system-server/ 整段转发到后端 ds-server。
# 静态文件来源：ADMIN_WEB_DIST（默认仓库里的 ../admin-console/packages/admin/dist，前端 npm run build 的产物）；PORTAL_DIST（默认 ../admin-console/packages/portal/dist）。
# 每次运行都把它复制到 $BASE_DIR/admin-web/，容器挂载那份（升级前端 = 换新的 dist 后重跑本脚本）。
. "$(dirname "$0")/common.sh"
WEB_SRC="${ADMIN_CONSOLE_SRC:-$HERE/../admin-console}"   # 前端 monorepo 目录（仓库里的 admin-console）
DIST="${ADMIN_WEB_DIST:-$WEB_SRC/packages/admin/dist}"
PORTAL="${PORTAL_DIST:-$WEB_SRC/packages/portal/dist}"   # 设计系统页 /designAssets/designSystem/（npm run build 的产物）
TPL="$WEB_SRC/deploy/nginx/default.conf.template"
[ -f "$DIST/index.html" ] || { echo "找不到管理台静态文件 $DIST/index.html（在 admin-console 目录里 npm run build 产出）" >&2; exit 1; }
[ -f "$PORTAL/index.html" ] || { echo "找不到设计系统页静态文件 $PORTAL/index.html（在 admin-console 目录里 npm run build 产出）" >&2; exit 1; }
[ -f "$TPL" ] || { echo "找不到 nginx 配置 $TPL" >&2; exit 1; }
WEB="$BASE_DIR/admin-web"
rm -rf "${WEB:?}/html.new" && mkdir -p "$WEB/templates" && cp -R "$DIST" "$WEB/html.new"
rm -rf "${WEB:?}/ds.new" && cp -R "$PORTAL" "$WEB/ds.new" && rm -rf "${WEB:?}/ds" && mv "$WEB/ds.new" "$WEB/ds"
rm -rf "${WEB:?}/html" && mv "$WEB/html.new" "$WEB/html"
cp "$TPL" "$WEB/templates/default.conf.template"
# nginx 的工作进程不是 root：放开读权限
chmod -R a+rX "$WEB"
replace ds-admin-web
docker run -d --name ds-admin-web --network "$NET" --restart unless-stopped \
  -e DS_SERVER_URL=http://ds-server:4390 \
  -e CLIENT_MAX_BODY_SIZE="${CLIENT_MAX_BODY_SIZE:-512m}" \
  -v "$WEB/html:/usr/share/nginx/html/designAssets/designSystemAdmin:ro" \
  -v "$WEB/ds:/usr/share/nginx/html/designAssets/designSystem:ro" \
  -v "$WEB/templates:/etc/nginx/templates:ro" \
  -p "${BIND_ADDR:-127.0.0.1}:$ADMIN_PORT:80" \
  "$NGINX_IMAGE" >/dev/null
sleep 2
if docker exec ds-admin-web wget -qO- http://127.0.0.1/design-system-server/healthz >/dev/null 2>&1; then
  echo "管理台已启动：${BIND_ADDR:-127.0.0.1}:$ADMIN_PORT（经网关的 HTTPS 地址访问 /designAssets/designSystemAdmin/）"
else
  echo "管理台网页起来了，但连不上后端，检查 ds-server 是否在运行（2-start-server.sh）：docker logs ds-admin-web" >&2; exit 1
fi
