#!/bin/sh
# 备份：MySQL（可编辑数据）+ 数据目录（发布产物等）。两样要一起备份、一起恢复。
# 用法：./backup.sh [备份目录]，默认 $BASE_DIR/backup
. "$(dirname "$0")/common.sh"
umask 077  # 备份里有全部数据，只给 root 读
OUT="${1:-$BASE_DIR/backup}"; mkdir -p "$OUT"
TS=$(date +%Y%m%d-%H%M%S)
if docker ps --format '{{.Names}}' | grep -qx ds-mysql; then
  docker exec ds-mysql sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --hex-blob "$MYSQL_DATABASE"' | gzip > "$OUT/mysql-$TS.sql.gz"
else
  echo "没有 ds-mysql 容器：请用你们的 MySQL 备份方式备份库 $MYSQL_DATABASE" >&2
fi
tar -czf "$OUT/data-$TS.tar.gz" -C "$BASE_DIR" data
ls -lh "$OUT" | tail -3
