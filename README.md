# trading-signal-watcher

X監視 → シグナル抽出 → Telegram通知 → MT5自動執行の全自動パイプライン。

---

## セットアップ前に準備するもの

以下を手元に用意してからセットアップを開始する。

| 必要なもの | 入手方法 |
|---|---|
| X API 4キー（API_KEY / API_SECRET / ACCESS_TOKEN / ACCESS_SECRET） | https://developer.x.com/ → Developer Portal → App作成（Read権限） |
| Telegram Bot TOKEN | Telegramで `@BotFather` → `/newbot` |
| Telegram Chat ID | Botにメッセージ送信後 → `https://api.telegram.org/bot<TOKEN>/getUpdates` の `chat.id` |

---

## 1. クローン & インストール

```bash
cd ~/Documents
git clone https://github.com/mototsugu-ando-dev/trading-signal-watcher.git
cd trading-signal-watcher
./scripts/setup.sh
```

`setup.sh` が完了すると `.env` が自動生成される。

---

## 2. .env を設定

```bash
vi .env
```

以下の項目を埋める（他はデフォルトのままでOK）:

```env
# X API（必須）
TWITTER_API_KEY=<取得した値>
TWITTER_API_SECRET=<取得した値>
TWITTER_ACCESS_TOKEN=<取得した値>
TWITTER_ACCESS_SECRET=<取得した値>

# Telegram（必須）
TELEGRAM_BOT_TOKEN=<BotFatherで取得したトークン>
TELEGRAM_CHAT_ID=<getUpdatesで確認したchat.id>

# MT5連携トークン（必須）— 16文字以上のランダム文字列
# 生成コマンド: node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
API_TOKEN=<生成した値>
```

> Anthropic APIは不要（ANTHROPIC_ENABLEDはfalseのまま）

---

## 3. セットアップ検証

```bash
npm run setup-check
```

すべて `pass` になればOK。

---

## 4. 動作テスト

```bash
# Telegram通知テスト（Telegramにメッセージが届くか確認）
npm run test:notify

# X取得テスト（ツイート7〜8件取得されればOK）
npm run test:x-fetch
```

---

## 5. 監視アカウント追加 & 常駐起動

```bash
npm run cli -- accounts add @syo_fxbtc
npm run cli -- accounts add @MUROxFX

npm run start      # pm2で常駐起動
pm2 startup        # 出力されたコマンドをそのまま実行（sudo が必要な場合あり）
pm2 save
```

Mac のスリープで止まらないよう無効化:
```bash
sudo pmset -a sleep 0
```

---

## 6. MT5 EA セットアップ

**前提**: Node.js側（手順5）が起動済みであること。

### 6-1. EA ファイルをコピー

MT5 メニュー → `ファイル → データフォルダを開く` → `MQL5/Experts/` に以下をコピー:

```
（このリポジトリ）mt5/TradingSignalExecutor.mq5
```

### 6-2. コンパイル

MT5 ナビゲーター → `エキスパートアドバイザ` 右クリック → `更新` →
`TradingSignalExecutor` 右クリック → `修正` → MetaEditorで **F7**。
`0 errors, 0 warnings` になればOK。

### 6-3. WebRequest許可設定

`ツール → オプション → エキスパートアドバイザ タブ`:
- `アルゴリズム取引を許可する` ✔
- `次のURLのWebRequestを許可する` ✔ → URL欄に追加:
  ```
  http://127.0.0.1:3000
  ```

### 6-4. EAをチャートに配置

1. 気配値で `XAUUSD` 右クリック → `チャートウィンドウ`
2. ナビゲーターから `TradingSignalExecutor` をチャートにドラッグ
3. 設定ダイアログ「パラメータ」タブ:

   | パラメータ | 設定値 |
   |---|---|
   | `InpServerUrl` | `http://127.0.0.1:3000` |
   | `InpApiToken` | `.env` の `API_TOKEN` と同じ値 |
   | `InpFixedLot` | `0.01`（任意で変更可） |
   | `InpSymbolFilter` | `XAUUSD`（ブローカーがサフィックス付きなら要変更） |

4. `全般タブ` → `アルゴリズム取引を許可する` ✔ → OK

チャート右上に **ニコちゃんマーク** が出れば稼働中。

### 6-5. MT5動作確認

Node.js側でテストシグナルを注入して、EAが拾うか確認する。

> **注意**: pm2を止めてから注入 → 起動の順で実行すること。

```bash
pm2 stop trading-signal-watcher

npx tsx scripts/inject-test-signal.ts --no-tpsl

pm2 start trading-signal-watcher
```

10秒以内にMT5の「エキスパート」タブに以下が出ればOK:

```
signal #X 発注成功 ticket=XXXXXXXX price=XXXX.XXXXX
```

確認後はポジションを手動クローズする（デモ口座推奨）。

---

## 動作確認チェックリスト

- [ ] `npm run test:notify` → Telegramにメッセージ届く
- [ ] `npm run test:x-fetch` → ツイート取得 エラー0件
- [ ] `pm2 status` → `online`
- [ ] MT5チャート右上にニコちゃんマーク
- [ ] MT5エキスパートタブに `TradingSignalExecutor 起動:` ログ
- [ ] inject-test-signal → MT5側に `発注成功` ログ

---

## 通常運用

```bash
pm2 logs trading-signal-watcher   # ログ確認
pm2 restart trading-signal-watcher # 再起動
npm run cli -- signals list        # 検出シグナル一覧
npm run cli -- stats authors       # 配信者別勝率
```

---

## ブローカー固有の注意

| ブローカー | XAUUSD シンボル名 |
|---|---|
| TitanFX | `XAUUSD` |
| XMTrading | `XAUUSDm`（マイクロ口座）/ `XAUUSD`（スタンダード口座） |

シンボル名が一致しないと EA が `skip: symbol が対象外` を返す。
その場合は `InpSymbolFilter` をブローカーのシンボル名に合わせる。

---

## Mac で MT5 を動かす方法

Mac にネイティブ版MT5はないため、いずれかを選択:

| 方法 | コスト | 安定性 |
|---|---|---|
| CrossOver | $60前後 | ○ |
| Parallels Desktop + Windows | $10〜/月 | ◎ |
| Windows VPS（さくら/AWS等） | $5〜/月 | ◎（24h推奨） |

VPS の場合は `.env` の `API_HOST=0.0.0.0` に変更し、VPSのIPでNode.jsにアクセスする。

---

詳細ドキュメント: [`docs/MAC_SETUP.md`](docs/MAC_SETUP.md) / [`docs/MT5_SETUP.md`](docs/MT5_SETUP.md)
