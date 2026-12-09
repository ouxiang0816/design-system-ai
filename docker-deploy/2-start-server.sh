#!/bin/sh
# 起后台服务（ds-server）。
. "$(dirname "$0")/common.sh"
if [ "$IDENTITY" = "tokens" ]; then
  [ -f "$BASE_DIR/conf/tokens.json" ] || { echo "IDENTITY=tokens 需要 $BASE_DIR/conf/tokens.json" >&2; exit 1; }
  ID_VAR="DS_IDENTITY_TOKENS_FILE=/etc/ds-server/tokens.json"
else
  [ -f "$BASE_DIR/conf/identity.mjs" ] || { echo "缺少身份模块 $BASE_DIR/conf/identity.mjs（写法见 conf-example/identity.example.mjs）" >&2; exit 1; }
  ID_VAR="DS_IDENTITY_MODULE=/etc/ds-server/identity.mjs"
fi
replace ds-server
ENV_FILE=$(envfile server <<E
DS_MYSQL_HOST=$MYSQL_HOST
DS_MYSQL_PORT=3306
DS_MYSQL_USER=$MYSQL_USER
DS_MYSQL_PASSWORD=$MYSQL_PASSWORD
DS_MYSQL_DATABASE=$MYSQL_DATABASE
DS_MYSQL_SSL=$MYSQL_SSL
DS_PLATFORM_ADMINS=$DS_PLATFORM_ADMINS
DS_PIXSO_HOSTS=$DS_PIXSO_HOSTS
DS_LOGIN_URL=$DS_LOGIN_URL
$ID_VAR
E
)
# --shm-size：发布前的渲染检查要起无头浏览器，默认 64M 共享内存不够用
# shellcheck disable=SC2086
docker run -d --name ds-server --network "$NET" --restart unless-stopped $SERVER_EXTRA_OPTS \
  --env-file "$ENV_FILE" --shm-size=512m \
  -p "${BIND_ADDR:-127.0.0.1}:$SERVER_PORT:4390" \
  -v "$BASE_DIR/data:/data" \
  -v "$BASE_DIR/conf:/etc/ds-server:ro" \
  "$SERVER_IMAGE" >/dev/null
printf "等待后台服务就绪"
for i in $(seq 1 60); do
  if docker exec ds-server wget -qO- http://127.0.0.1:4390/healthz 2>/dev/null; then echo; exit 0; fi
  if [ "$(docker inspect -f '{{.State.Running}}' ds-server 2>/dev/null)" != "true" ]; then echo; docker logs --tail 30 ds-server; exit 1; fi
  printf "."; sleep 2
done
echo; docker logs --tail 30 ds-server; exit 1
