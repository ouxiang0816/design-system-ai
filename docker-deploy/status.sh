#!/bin/sh
# 看各容器的状态和后台的健康检查。
. "$(dirname "$0")/common.sh"
docker ps -a --filter "network=$NET" --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
echo; docker exec ds-server wget -qO- http://127.0.0.1:4390/design-system-server/healthz 2>/dev/null || echo "后台服务（ds-server）健康检查失败"
echo; docker exec ds-admin-web wget -qO- http://127.0.0.1/design-system-server/healthz 2>/dev/null || echo "管理台网页（ds-admin-web）连不上后端"
echo
