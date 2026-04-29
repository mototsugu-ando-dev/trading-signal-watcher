# Mac環境 セットアップガイド

このドキュメントは Idesignaz555 様のMac環境にこのシステムを展開する手順です。

## 前提

- macOS（Apple Silicon または Intel どちらでも可）
- Homebrew インストール済み（未インストール: https://brew.sh/ ）
- Node.js 20以上
- LINE for Mac インストール済み
- MT5 for Mac（Wine/CrossOver経由 または ParallelsでWindows MT5）

---

## 1. リポジトリクローン

```bash
cd ~/Documents
git clone https://github.com/mototsugu-ando-dev/trading-signal-watcher.git
cd trading-signal-watcher
```

## 2. 依存関係インストール

```bash
./scripts/setup.sh
```

setup.sh は以下を行います:
- `npm install`
- `npx playwright install chromium`（TradingViewスナップショット用）
- `.env.example` → `.env` のコピー（既に存在すれば上書きしない）
- DBマイグレーション

### Node.js が無い場合

```bash
brew install node@20
```

## 3. .env を編集

```bash
vi .env  # またはお好みのエディタ
```

最低限以下を埋めます:

| キー | 内容 | 取得方法 |
|---|---|---|
| `TWITTER_API_KEY` 他4キー | X API認証 | https://developer.x.com/ で App作成 |
| `TELEGRAM_BOT_TOKEN` | Telegram Bot | `@BotFather` で `/newbot` |
| `TELEGRAM_CHAT_ID` | 通知先 | `https://api.telegram.org/bot<TOKEN>/getUpdates` で取得 |
| `API_TOKEN` | MT5連携認証 | `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"` |

## 4. セットアップ検証

```bash
npm run setup-check
```

すべて `pass` または `warn` であればOK。`fail` があれば対処。

## 5. 監視アカウント追加

```bash
npm run cli -- accounts add @syo_fxbtc
npm run cli -- accounts add @MTROxFX
```

## 6. Node.js 常駐起動

```bash
npm run start                # pm2で起動
pm2 startup                  # 自動起動設定（指示されたコマンドを実行）
pm2 save                     # 現在の状態を保存
sudo pmset -a sleep 0        # スリープ無効化（24h稼働のため）
```

## 7. MT5 EA セットアップ

詳細は [MT5_SETUP.md](MT5_SETUP.md) を参照。

## 8. LINE OpenChat 受信ヘルパー起動

クリップボード監視方式（推奨）:

```bash
# LINE for Macで OpenChat メッセージを「コピー」すると自動的にAPIに投入される
bash scripts/mac/openchat-clipboard-watcher.sh
```

pm2で常駐させたい場合:

```bash
pm2 start scripts/mac/openchat-clipboard-watcher.sh \
  --name openchat-watcher --interpreter bash
pm2 save
```

### 動作確認

LINEで適当なメッセージをコピー → スクリプトのターミナルに `✓ category=...` が表示されればOK。

```bash
npm run cli -- openchat list --limit 10
```

---

## 動作確認チェックリスト

- [ ] `npm run setup-check` が完了
- [ ] `npm run cli -- accounts list` で監視アカウント確認
- [ ] `npm run logs` でエラーが出ていない
- [ ] `curl -H "X-API-KEY: <TOKEN>" http://127.0.0.1:3000/api/health` が `{"success":true...}` を返す
- [ ] MT5 EA が起動済み（チャート右上に EA名 + ニコちゃん）
- [ ] OpenChatクリップボード監視が起動済み
- [ ] Telegram通知が手動テストで届く: `npm run test:notify`

---

## 運用Tips

- **ログ確認**: `npm run logs` または `pm2 logs trading-signal-watcher`
- **再起動**: `npm run restart`
- **DB状態確認**: `sqlite3 data/db.sqlite "SELECT * FROM signals ORDER BY id DESC LIMIT 5"`
- **バックアップ**: 毎日 03:00 JST に GitHub の `backup` ブランチへ自動push（`BACKUP_ENABLED=true` 時）
- **手動バックアップ**: `bash scripts/backup.sh`
- **PC移行**: `git checkout backup -- data/` で復元

## トラブル時

- **`npm run setup-check` が fail**: `.env` の該当キーを再確認
- **EA が auto trading disabled**: MT5 ツールバーの「アルゴリズム取引」をON
- **EA が WebRequest 失敗**: MT5の `ツール → オプション → エキスパートアドバイザ` で `http://127.0.0.1:3000` を追加
- **OpenChat 受信されない**: クリップボード監視のターミナルが起動しているか / `.env` の `API_TOKEN` 一致
- **Macスリープで監視止まる**: `sudo pmset -a sleep 0` 確認
