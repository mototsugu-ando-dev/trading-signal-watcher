#!/usr/bin/env bash
# trading-signal-watcher: 単発投入ヘルパー（macOS 共有メニュー / Shortcuts から呼ぶ）
#
# 使い方:
#   echo "メッセージ本文" | bash scripts/mac/openchat-ingest.sh [送信者名]
#   bash scripts/mac/openchat-ingest.sh "送信者名" "メッセージ本文"
#
# AppleScript / Shortcuts から:
#   do shell script "echo 'XAUUSD ショート' | bash /path/to/scripts/mac/openchat-ingest.sh 配信者名"

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="$SCRIPT_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: .env が見つかりません: $ENV_FILE"
  exit 1
fi

API_TOKEN="$(grep -E '^API_TOKEN=' "$ENV_FILE" | head -1 | cut -d= -f2-)"
API_PORT="$(grep -E '^API_PORT=' "$ENV_FILE" | head -1 | cut -d= -f2-)"
API_HOST="$(grep -E '^API_HOST=' "$ENV_FILE" | head -1 | cut -d= -f2-)"

API_PORT="${API_PORT:-3000}"
API_HOST="${API_HOST:-127.0.0.1}"
ENDPOINT="http://${API_HOST}:${API_PORT}/api/openchat/ingest"

SENDER="${1:-}"
MESSAGE="${2:-}"

if [ -z "$MESSAGE" ]; then
  # stdinから読み込み
  MESSAGE="$(cat)"
fi

if [ -z "$MESSAGE" ]; then
  echo "ERROR: メッセージが空です"
  exit 1
fi

MSG_ID="manual-$(date +%s)-$RANDOM"
export MSG_ID MESSAGE SENDER

PAYLOAD=$(/usr/bin/python3 - <<EOF
import json, os
data = {
    "sourceMessageId": os.environ["MSG_ID"],
    "message": os.environ["MESSAGE"],
    "sourceChat": "manual",
}
sender = os.environ.get("SENDER", "").strip()
if sender:
    data["senderName"] = sender
print(json.dumps(data, ensure_ascii=False))
EOF
)

curl -sS -X POST \
  -H "Content-Type: application/json" \
  -H "X-API-KEY: $API_TOKEN" \
  -d "$PAYLOAD" \
  "$ENDPOINT"
echo ""
