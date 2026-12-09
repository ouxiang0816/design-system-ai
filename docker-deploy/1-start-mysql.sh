#!/bin/sh
# 用容器起 MySQL 8.0（已有 MySQL 的话跳过这一步，把 deploy.env 的 MYSQL_HOST 改成它的地址）。
. "$(dirname "$0")/common.sh"
mkdir -p "$BASE_DIR/mysql"
replace ds-mysql
ENV_FILE=$(envfile mysql <<E
MYSQL_ROOT_PASSWORD=$MYSQL_ROOT_PASSWORD
MYSQL_DATABASE=$MYSQL_DATABASE
MYSQL_USER=$MYSQL_USER
MYSQL_PASSWORD=$MYSQL_PASSWORD
TZ=Asia/Shanghai
E
)
# shellcheck disable=SC2086
docker run -d --name ds-mysql --network "$NET" --restart unless-stopped $MYSQL_EXTRA_OPTS \
  --env-file "$ENV_FILE" \
  -p "127.0.0.1:$MYSQL_PORT:3306" \
  -v "$BASE_DIR/mysql:/var/lib/mysql" \
  "$MYSQL_IMAGE" --character-set-server=utf8mb4 --collation-server=utf8mb4_0900_ai_ci --max-allowed-packet=64M >/dev/null
printf "等待 MySQL 就绪"
for i in $(seq 1 90); do
  if docker exec ds-mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -e "SELECT 1" >/dev/null 2>&1'; then
    # 初始化阶段会有一个临时实例，确认业务库已建好才算就绪
    if docker exec ds-mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -e "USE \`$MYSQL_DATABASE\`" >/dev/null 2>&1'; then echo " 好了"; exit 0; fi
  fi
  printf "."; sleep 2
done
echo; echo "MySQL 3 分钟内没有就绪，看日志：docker logs ds-mysql" >&2; exit 1
