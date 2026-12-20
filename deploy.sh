#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
docker compose version >/dev/null
if [ ! -e .env ]; then
  printf 'HOST_KEY=%s\n' "$(openssl rand -hex 20)" > .env
  echo '已生成创建口令，首次创建旅行请在本机查看 .env 中的 HOST_KEY。'
fi
docker compose up -d --build
echo '请访问 http://127.0.0.1:4317'
