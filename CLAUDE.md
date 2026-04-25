# trading-signal-watcher — Claude Code ワンショット運用ガイド

このリポジトリは **Idesignaz555様の自動売買シグナル監視システム第1段階**です。

X（@syo_fxbtc / @MTROxFX）の投稿を監視し、エントリーシグナル（ロング/ショート）を検出すると LINE または Telegram に通知します。

第1段階は通知まで。実発注は第2段階で実装。

---

## ワンショットセットアップ（初回／PC移行時）

このリポジトリを新しいMacにcloneした場合、Claude Code に以下を伝えるだけでセットアップできます:

> **「`CLAUDE.md` の手順に従って初期セットアップを実行してください」**

Claude Code は以下を自動で行います:

1. `./scripts/setup.sh` 実行（`npm install` + `.env` テンプレ作成 + マイグレーション）
2. `.env` の必要項目を確認・ヒアリング
3. APIキー入力後、再度 `./scripts/setup.sh` で完了
4. `npm run test:x-fetch` で X 取得テスト
5. `npm run test:notify` で通知テスト
6. `npm run start` で常駐起動
7. `pm2 startup` + `pm2 save` で自動起動
8. `sudo pmset -a sleep 0` でスリープ無効化

詰まったら Claude Code に「ログを確認して原因を教えて」と聞いてください。

---

## .env で必要な設定項目

### X API（必須・全部）
- `TWITTER_API_KEY`
- `TWITTER_API_SECRET`
- `TWITTER_ACCESS_TOKEN`
- `TWITTER_ACCESS_SECRET`

X Developer Portal（https://developer.x.com/） で「Read and Write」権限のあるAppから取得。OAuth 1.0a の4キーが揃っていればOK。

### 通知チャネル — Telegram 確定

`NOTIFY_CHANNEL=TELEGRAM`（既定値）

#### Mac へ Telegram for Mac をインストール

- Mac App Store で「Telegram」検索（推奨）
- または https://desktop.telegram.org/ から `.dmg`

スマホ Telegram と同一アカウントでログインすると自動同期される。

#### Bot 作成と TOKEN 取得

1. Telegram で `@BotFather` を検索 → 開始
2. `/newbot` コマンドを送信
3. Bot の表示名（例: `Trading Signal Watcher`）と ユーザー名（末尾 `_bot` 必須／例: `trading_signal_watcher_bot`）を入力
4. 表示されたトークンを `.env` の `TELEGRAM_BOT_TOKEN` に設定

#### chat_id の取り方

1. Telegram で通知を受け取りたいグループを作成
2. 作成した Bot をグループに追加（個別の場合は Bot に何かメッセージを送る）
3. ブラウザで以下にアクセス:
   ```
   https://api.telegram.org/bot<TOKEN>/getUpdates
   ```
4. レスポンス JSON の `chat.id`（グループは負の整数 / 個別は正の整数）を `.env` の `TELEGRAM_CHAT_ID` に設定

#### LINE は今回未使用

`src/notify/line.ts` は実装済みだが今回は使わない。`NOTIFY_CHANNEL=TELEGRAM` のため呼ばれない。将来切替時のために残してある。

---

## 主要コマンド

```bash
# 監視アカウント管理
npm run cli -- accounts list
npm run cli -- accounts add @syo_fxbtc
npm run cli -- accounts disable @MTROxFX

# シグナル一覧
npm run cli -- signals list --limit 30

# トレード結果記録（手動・第1段階）
npm run cli -- outcome 12 --tp --pnl 20    # signal_id=12 が TP到達 +20pips
npm run cli -- outcome 13 --sl --pnl -10   # signal_id=13 が SL到達 -10pips

# 単発テスト
npm run cli -- run-once

# pm2 操作
npm run start         # 起動
npm run logs          # ログ
npm run status        # 状態
npm run stop          # 停止
npm run restart       # 再起動
```

---

## ファイル構成

```
src/
├── index.ts             エントリポイント（cron常駐）
├── cli.ts               CLI（accounts / signals / outcome）
├── config.ts            .env 読み込み
├── logger.ts            ログ
├── db/
│   ├── connection.ts    sql.js 接続
│   ├── schema.ts        マイグレーション（6テーブル）
│   └── repositories/    各テーブルCRUD
├── x/
│   ├── client.ts        X API クライアント
│   └── monitor.ts       since_id差分取得
├── signals/
│   └── extractor.ts     ルールベース抽出（正規表現）
├── scoring/
│   └── confidence.ts    信頼度算出（第1段階はスタブ）
├── rag/
│   └── search.ts        類似シグナル検索（SQL）
├── notify/
│   ├── telegram.ts      Telegram送信
│   ├── line.ts          LINE送信
│   ├── formatter.ts     通知メッセージ生成
│   └── index.ts         チャネル選択+冪等送信
└── scheduler/
    └── runner.ts        ① X取得→② 抽出→③ 採点→④ 判定→⑤ 通知
```

---

## DB スキーマ（6テーブル）

| テーブル | 役割 | 冪等キー |
|---|---|---|
| `tweets` | 取得した全ツイート | `id (PK)` |
| `signals` | エントリー抽出結果 | `tweet_id (UNIQUE)` |
| `evaluations` | スコアリング・LLM結果 | - |
| `notifications` | 通知履歴 | `evaluation_id (UNIQUE)` |
| `outcomes` | トレード結果 | `signal_id (UNIQUE)` |
| `fetch_state` | 取得状態（since_id管理） | `account (PK)` |

---

## 第2段階に進む条件

データ蓄積（推奨1〜2週間以上）後、以下が揃ったら第2段階の見積もりを依頼:

- [ ] 50件以上のシグナル蓄積
- [ ] outcomes テーブルへの勝敗記録（手動入力）
- [ ] 各監視アカウントの傾向把握
- [ ] 通知精度の評価

第2段階で実装予定:
- Gate.io への自動エントリー
- BTC/USDT 監視追加
- TP/SL 自動判定で outcomes 自動記録
- スコアリング本実装（ニュートラル0.5 → 重み付き計算）
- 学習サイクル

---

## トラブルシューティング

| 症状 | 確認 |
|---|---|
| 通知が来ない | `npm run logs` でエラー確認、`.env` のキー確認 |
| X API 401エラー | OAuth 1.0a 4キーが揃っているか |
| LINE 送信失敗 | 公式アカウントが対象に追加されているか・targetID正しいか |
| Telegram 送信失敗 | Bot がチャットに追加されているか・chatID正しいか |
| Mac再起動後動かない | `pm2 resurrect` または `npm run start` 再実行 |
| 同じツイートが何度も通知 | 通常起きない。`notifications.evaluation_id` UNIQUE制約確認 |

詳細トラブルシューティングは `README.md` 参照。
