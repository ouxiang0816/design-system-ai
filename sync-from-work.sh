#!/bin/sh
# 把 work/ 里的最新文件同步到本仓库（只读 work/，不改它），然后自己 git add / commit / push。
set -e
SRC="${SRC:-/Users/oo/Downloads/设计系统AI化/01_内网迁移包（主线）/work}"
DST="$(cd "$(dirname "$0")" && pwd)"
for d in admin-console ds-server docker-deploy converter-skill-v8; do
  rsync -a --delete \
    --exclude node_modules --exclude .git --exclude .DS_Store \
    --exclude 'dist' --exclude 'dist-*' --exclude out \
    --exclude '*.log' --exclude 'config.json' --exclude 'tokens.json' \
    --exclude '.env' --exclude '.env.local' --exclude '.env.*.local' --exclude 'deploy.env' \
    --exclude '.gitignore' \
    "$SRC/$d/" "$DST/$d/"
done
echo "同步完成：$DST"
