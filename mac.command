#!/bin/zsh
set -eu
cd "$(dirname "$0")"
umask 077
if ! command -v node >/dev/null || ! node -e 'process.exit(+process.versions.node.split(".")[0]<24?1:0)'; then
  echo '请先安装 Node.js 24 或更新版本。'
  exit 1
fi
if [ ! -e .env ]; then
  printf 'HOST_KEY=%s\n' "$(openssl rand -hex 20)" > .env
fi
if [ ! -f node_modules/playwright-core/package.json ] || [ ! -f node_modules/ws/package.json ] || [ ! -f node_modules/@novnc/novnc/package.json ]; then
  npm ci --ignore-scripts
fi
echo '请在本机查看 .env 中的 HOST_KEY 创建口令。'
echo '打开 http://127.0.0.1:4317，关闭终端将停止服务。'
exec node --env-file=.env server.js
