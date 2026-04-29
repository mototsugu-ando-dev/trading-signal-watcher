#!/usr/bin/env bash
# trading-signal-watcher セットアップスクリプト（macOS）

set -e

echo "==> Node.js バージョン確認"
node --version

echo "==> 依存パッケージインストール"
npm install

echo "==> Playwrightブラウザ（Chromium）インストール"
npx playwright install chromium

echo "==> .env チェック"
if [ ! -f .env ]; then
  echo "  .env が存在しません。.env.example をコピーします"
  cp .env.example .env
  echo ""
  echo "  → .env を編集して APIキーを設定してください"
  echo "  → 編集後にもう一度 ./scripts/setup.sh を実行してください"
  exit 0
fi

echo "==> DBマイグレーション"
npm run db:migrate

echo "==> pm2 のグローバルインストール確認"
if ! command -v pm2 >/dev/null 2>&1; then
  echo "  pm2 が未インストール。インストールします"
  npm install -g pm2
fi

echo ""
echo "==> セットアップ完了"
echo ""
echo "次のステップ:"
echo "  1. npm run test:x-fetch    # X取得テスト"
echo "  2. npm run test:notify     # 通知テスト"
echo "  3. npm run start           # 常駐起動"
echo "  4. pm2 startup             # Mac起動時自動起動"
echo "  5. pm2 save                # 状態保存"
echo "  6. sudo pmset -a sleep 0   # スリープ無効化（要パスワード）"
