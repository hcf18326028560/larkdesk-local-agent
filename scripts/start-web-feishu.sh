#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$ROOT_DIR/data/runtime-logs"
mkdir -p "$LOG_DIR"

if [[ ! -f "$ROOT_DIR/apps/web/package.json" ]]; then
  echo "[web+feishu] 当前仓库没有可运行的 apps/web 源码入口。"
  echo "[web+feishu] 已改为仅启动 server（其中已包含 Feishu long connection）。"
  exec bash "$ROOT_DIR/scripts/start-all-services.sh"
fi

export STARTUP_BROWSER_UI="${STARTUP_BROWSER_UI:-headless}"
export STARTUP_OPEN_CHATGPT="false"
export STARTUP_OPEN_GEMINI="false"
export STARTUP_OPEN_DOUBAO="false"
export STARTUP_OPEN_DEEPSEEK="false"
export STARTUP_OPEN_CLAUDE="false"
export STARTUP_OPEN_QWEN="false"
export STARTUP_OPEN_GROK="false"

cd "$ROOT_DIR"

if [[ -f "$ROOT_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT_DIR/.env"
  set +a
fi

WEB_PORT="${WEB_PORT:-3001}"
WEB_HOST="${WEB_HOST:-127.0.0.1}"
SERVER_URL="${WEB_SERVER_URL:-http://127.0.0.1:3000}"
SERVER_LOG="$LOG_DIR/web-feishu-server.log"
WEB_LOG="$LOG_DIR/web-feishu-web.log"

echo "[web+feishu] starting server + web (browser noise disabled)"
echo "[web+feishu] web=http://${WEB_HOST}:${WEB_PORT} server=${SERVER_URL}"
echo "[web+feishu] logs: server=$SERVER_LOG web=$WEB_LOG"

bash "$ROOT_DIR/scripts/stop-dev-stack.sh"

(
  exec bash "$ROOT_DIR/scripts/start-dev-stack.sh"
) >"$SERVER_LOG" 2>&1 &

SERVER_PID=$!

(
  cd "$ROOT_DIR/apps/web"
  exec pnpm dev --hostname "$WEB_HOST" --port "$WEB_PORT"
) >"$WEB_LOG" 2>&1 &

WEB_PID=$!

echo "[web+feishu] pids: server=$SERVER_PID web=$WEB_PID"

cleanup() {
  kill "$SERVER_PID" "$WEB_PID" 2>/dev/null || true
}

trap cleanup EXIT INT TERM
wait -n "$SERVER_PID" "$WEB_PID"
