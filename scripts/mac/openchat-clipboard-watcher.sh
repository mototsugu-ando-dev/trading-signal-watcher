#!/usr/bin/env bash
# trading-signal-watcher: macOS 用クリップボード監視ヘルパー
#
# LINE OpenChat で受信したメッセージを「コピー」すると
# このスクリプトが自動検知して /api/openchat/ingest に POST する。
#
# 使い方:
#   bash scripts/mac/openchat-clipboard-watcher.sh
#
# 終了は Ctrl+C。
# pm2で常駐させたい場合は: pm2 start --name openchat-watcher scripts/mac/openchat-clipboard-watcher.sh
#
# 注意:
#  - 1秒ごとにクリップボードをポーリングする
#  - 同じテキストは連続検知しない（変化検知のみ）
#  - 10字未満は無視（誤検知防止）

set -euo pipefail

# .env を読み込む（API_TOKEN / API_PORT）
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="$SCRIPT_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: .env が見つかりません: $ENV_FILE"
  exit 1
fi

# 必要な変数だけ抽出（grep）
API_TOKEN="$(grep -E '^API_TOKEN=' "$ENV_FILE" | head -1 | cut -d= -f2-)"
API_PORT="$(grep -E '^API_PORT=' "$ENV_FILE" | head -1 | cut -d= -f2-)"
API_HOST="$(grep -E '^API_HOST=' "$ENV_FILE" | head -1 | cut -d= -f2-)"

API_PORT="${API_PORT:-3000}"
API_HOST="${API_HOST:-127.0.0.1}"

if [ -z "$API_TOKEN" ]; then
  echo "ERROR: API_TOKEN が .env に設定されていません"
  exit 1
fi

ENDPOINT="http://${API_HOST}:${API_PORT}/api/openchat/ingest"
MIN_LEN=10
LAST_TEXT=""

echo "OpenChat クリップボード監視を開始"
echo "  endpoint: $ENDPOINT"
echo "  Ctrl+C で終了"
echo ""

while true; do
  CURRENT="$(pbpaste 2>/dev/null || echo '')"

  if [ -n "$CURRENT" ] && [ "$CURRENT" != "$LAST_TEXT" ] && [ ${#CURRENT} -ge $MIN_LEN ]; then
    LAST_TEXT="$CURRENT"
    MSG_ID="clipboard-$(date +%s)-$$"

    # JSON エスケープ（Python 3 を使用）
    PAYLOAD=$(/usr/bin/python3 - <<EOF
import json, os, sys
data = {
    "sourceMessageId": os.environ["MSG_ID"],
    "message": os.environ["CURRENT"],
    "sourceChat": "clipboard"
}
print(json.dumps(data, ensure_ascii=False))
EOF
)
    export MSG_ID CURRENT

    RESP="$(curl -sS -X POST \
      -H "Content-Type: application/json" \
      -H "X-API-KEY: $API_TOKEN" \
      -d "$PAYLOAD" \
      "$ENDPOINT" || true)"

    if echo "$RESP" | grep -q '"success":true'; then
      CATEGORY=$(echo "$RESP" | /usr/bin/python3 -c "import json,sys; print(json.load(sys.stdin)['data']['category'])" 2>/dev/null || echo "?")
      echo "$(date +'%H:%M:%S') ✓ category=$CATEGORY len=${#CURRENT}"
    else
      echo "$(date +'%H:%M:%S') ✗ 投入失敗: $RESP"
    fi
  fi

  sleep 1
done
