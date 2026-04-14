#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

export STARTUP_BROWSER_UI="${STARTUP_BROWSER_UI:-headless}"
export STARTUP_OPEN_CHATGPT="${STARTUP_OPEN_CHATGPT:-false}"
export STARTUP_OPEN_GEMINI="${STARTUP_OPEN_GEMINI:-false}"
export STARTUP_OPEN_DOUBAO="${STARTUP_OPEN_DOUBAO:-false}"
export STARTUP_OPEN_DEEPSEEK="${STARTUP_OPEN_DEEPSEEK:-false}"
export STARTUP_OPEN_CLAUDE="${STARTUP_OPEN_CLAUDE:-false}"
export STARTUP_OPEN_QWEN="${STARTUP_OPEN_QWEN:-false}"
export STARTUP_OPEN_GROK="${STARTUP_OPEN_GROK:-false}"

bash "$ROOT_DIR/scripts/stop-dev-stack.sh"
exec bash "$ROOT_DIR/scripts/start-dev-stack.sh"
