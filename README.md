# trading-signal-watcher

X監視+ルールベースシグナル検出+LINE/Telegram通知システム（Idesignaz555様 第1段階）

クライアント向けの操作マニュアルは [`docs/USER_MANUAL.md`](docs/USER_MANUAL.md) を参照。

## 動作要件

- macOS 12.4 以上
- Node.js 20 以上
- X API（OAuth 1.0a／従量課金）
- Telegram Bot（@BotFather で作成）
- Telegram for Mac（Mac App Store 経由）

## クイックスタート

```bash
# 1. clone
git clone <YOUR_REPO_URL> ~/trading-signal-watcher
cd ~/trading-signal-watcher

# 2. セットアップ
./scripts/setup.sh

# 3. .env を編集（APIキー入力）
# その後もう一度 setup.sh 実行
./scripts/setup.sh

# 4. 監視アカウント追加
npm run cli -- accounts add @syo_fxbtc
npm run cli -- accounts add @MUROxFX

# 5. テスト
npm run test:x-fetch
npm run test:notify

# 6. 常駐起動
npm run start
pm2 startup     # Mac起動時自動起動
pm2 save

# 7. スリープ無効化
sudo pmset -a sleep 0
```

## ドキュメント

- [`CLAUDE.md`](CLAUDE.md) — Claude Code 用ワンショット運用ガイド
- [`docs/USER_MANUAL.md`](docs/USER_MANUAL.md) — クライアント向け操作説明書

## ライセンス

非公開（受託開発）
