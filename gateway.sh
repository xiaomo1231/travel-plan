#!/bin/sh
# Optional, per-channel Docker workers on the private compose network.
set -eu
cd "$(dirname "$0")"
umask 077
channel=${1:-}
task=${2:-status}
case "$channel" in qq|wechat) ;; *) echo '请选择 qq 或 wechat' >&2; exit 2;; esac
if [ "$task" = init ]; then
  if [ ! -f .env ] || ! grep -q '^HOST_KEY=.' .env; then
    echo '请先用 sh deploy.sh 部署旅行服务。' >&2
    exit 1
  fi
  if ! grep -q '^TRIP_GATEWAY_KEY=' .env; then
    key=$(openssl rand -hex 32)
    printf '\nTRIP_GATEWAY_KEY=%s\n' "$key" >> .env
    echo '已生成网关口令，请按原方式重新部署旅行网页使它生效。'
  fi
fi
stack(){
  docker compose -f compose.yaml -f compose.chat.yaml --profile "$channel" "$@"
}
case "$task" in
  start) stack up --no-deps -d "$channel";;
  stop) stack stop "$channel";;
  status) stack ps --all "$channel";;
  health) stack exec -T "$channel" node chat.mjs "$channel" health;;
  init|login|check|allow-user|remove-user|allow-group|remove-group)
    if [ -n "$(stack ps -q --status running "$channel")" ]; then
      echo "请先用 sh gateway.sh $channel stop 停止此通道，避免两个进程修改登录资料。" >&2
      exit 1
    fi
    if [ "$task" = init ]; then stack build "$channel"; fi
    if [ "$task" = login ] && [ ! -t 1 ]; then echo '扫码请使用交互终端。' >&2; exit 1; fi
    stack run --rm --no-deps "$channel" "$@"
    ;;
  *) echo '可用 init / login / check / start / stop / status / health 以及 QQ 白名单命令。' >&2; exit 2;;
esac
