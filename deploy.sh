#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
docker compose version >/dev/null
if [ ! -e .env ]; then
  printf 'HOST_KEY=%s\n' "$(openssl rand -hex 20)" > .env
  echo '已生成创建口令，首次创建旅行请在本机查看 .env 中的 HOST_KEY。'
fi
if [ "${1:-}" = "--lite" ]; then
  docker compose up -d --build
else
  if ! grep -q '^TRAVEL_WINDOW_KEY=' .env; then
    printf '\nTRAVEL_WINDOW_KEY=%s\n' "$(openssl rand -hex 32)" >> .env
  fi
  docker compose -f compose.yaml -f compose.browser.yaml up -d --build
  echo '已启用内置浏览器。请在本机 .env 查看独立窗口口令 TRAVEL_WINDOW_KEY，勿发给队员。'
fi
echo '请访问 http://127.0.0.1:4317'
