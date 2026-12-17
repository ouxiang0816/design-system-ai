#!/bin/sh
# 起后台服务（ds-server）。
# 配置（含数据库连接）全部写进配置文件 $BASE_DIR/conf/ds-server.json，挂给容器（统一登录门户方案：数据库配置不走环境变量）。
# 文件只给容器里运行服务的 node 用户（uid 1000）读写，密码不出现在命令行、环境变量和 docker inspect 里。
# 服务不做鉴权（用户字段由前端随请求传），不再需要身份模块、令牌文件和登录页地址；权限判断这一期默认关（DS_AUTH=on 才开）。
# 接口都在 /design-system-server/ 前缀下，健康检查是 /design-system-server/healthz。
. "$(dirname "$0")/common.sh"
# JSON 字符串转义（反斜杠、双引号）
js() { printf '"%s"' "$(printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g')"; }
ADMINS=$(printf '%s' "$DS_PLATFORM_ADMINS" | tr ',' '\n' | sed 's/^ *//; s/ *$//' | grep -v '^$' | while read -r a; do printf '%s,' "$(js "$a")"; done | sed 's/,$//')
CONF="$BASE_DIR/conf/ds-server.json"
( umask 077; cat > "$CONF" <<E
{
  "host": "0.0.0.0",
  "port": 4390,
  "dataDir": "/data",
  "resourcesKit": "/app/resources/design-system-kit",
  "platformAdmins": [$ADMINS],
  $( [ -n "$DS_PIXSO_HOSTS" ] && printf '"pixsoHosts": %s,' "$(js "$DS_PIXSO_HOSTS")" )
  $( [ -n "$DS_PUBLIC_URL" ] && printf '"publicUrl": %s,' "$(js "$DS_PUBLIC_URL")" )
  $( [ -n "$DS_RELAY_ALLOW_PATHS" ] && printf '"relayAllowPaths": %s,' "$(js "$DS_RELAY_ALLOW_PATHS")" )
  $( [ -f "$BASE_DIR/conf/fetch-subscribe.js" ] && printf '"fetchSubscribeFile": "/etc/ds-server/fetch-subscribe.js",' )
  "renderCheck": $(case "$DS_RENDER_CHECK" in 0|false|off|no) echo false;; *) echo true;; esac),
  "auth": $(case "$DS_AUTH" in 1|true|on) echo true;; *) echo false;; esac),
  "mysql": {
    "host": $(js "$MYSQL_HOST"),
    "port": ${MYSQL_PORT_IN_NET:-3306},
    "user": $(js "$MYSQL_USER"),
    "password": $(js "$MYSQL_PASSWORD"),
    "database": $(js "$MYSQL_DATABASE"),
    "ssl": $(js "${MYSQL_SSL:-on}")
  }
}
E
)
# 容器里服务以 node 用户（uid 1000）运行：配置文件归它，权限 600
chown 1000:1000 "$CONF" 2>/dev/null || echo "提示：没能把 $CONF 的归属改成 uid 1000（不是 root 运行？），容器里可能读不到它" >&2
chmod 600 "$CONF"
# 容器里的 node 用户要能进入配置目录才读得到上面的文件：目录给 711（只能进入、不能列目录），里面其他文件（MySQL 容器的环境变量文件）仍是 600。
# 服务器 umask 是 077 时 common.sh 建出的目录是 700，node 用户进不去，服务会读不到配置（以前表现为「没有配置 MySQL」）。
chmod 711 "$BASE_DIR/conf"
# 内网的组件库取数脚本：$BASE_DIR/conf/fetch-subscribe.js 存在就用它（容器里是 /etc/ds-server/fetch-subscribe.js），不存在用镜像自带的演示版。
# 它不含密码，给容器里的 node 用户可读（644）。替换后不用重启：后台每次现读这个文件，网站下次打开组件库弹窗就用新的。
if [ -f "$BASE_DIR/conf/fetch-subscribe.js" ]; then chmod 644 "$BASE_DIR/conf/fetch-subscribe.js"; echo "组件库取数脚本：使用 $BASE_DIR/conf/fetch-subscribe.js"; fi
# 旧版本留下的环境变量文件（里面有数据库密码）不再使用
rm -f "$BASE_DIR/conf/server.env"
replace ds-server
# --shm-size：发布前的渲染检查要起无头浏览器，默认 64M 共享内存不够用
# shellcheck disable=SC2086
docker run -d --name ds-server --network "$NET" --restart unless-stopped $SERVER_EXTRA_OPTS \
  -e DS_SERVER_CONFIG=/etc/ds-server/ds-server.json --shm-size=512m \
  -p "${BIND_ADDR:-127.0.0.1}:$SERVER_PORT:4390" \
  -v "$BASE_DIR/data:/data" \
  -v "$BASE_DIR/conf:/etc/ds-server:ro" \
  "$SERVER_IMAGE" >/dev/null
printf "等待后台服务就绪"
for i in $(seq 1 60); do
  if server_healthz 2>/dev/null; then echo; exit 0; fi
  if [ "$(docker inspect -f '{{.State.Running}}' ds-server 2>/dev/null)" != "true" ]; then echo; docker logs --tail 30 ds-server; exit 1; fi
  printf "."; sleep 2
done
echo; docker logs --tail 30 ds-server; exit 1
