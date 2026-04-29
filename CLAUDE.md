# trading-signal-watcher — 運用ガイド

このリポジトリは **Idesignaz555様の自動売買シグナル監視システム** です。

## システム全体像

```
データ取得層
  ├─ X (@syo_fxbtc / @MUROxFX) を 15分間隔でポーリング
  └─ LINE OpenChat ← Macヘルパー経由でメッセージ取り込み

処理層
  ├─ Signal Extractor      正規表現でシグナル抽出
  ├─ OpenChat Classifier   Pre-Entry / Entry / Result 判定
  └─ Knowledge Base (SQLite)
       tweets, signals, evaluations, notifications, outcomes,
       open_chat_log, pattern_stats, fetch_state

知能層
  ├─ Pattern Learner       配信者別 / 時間帯別 / 曜日別 winrate
  ├─ RAG                   類似シグナル検索（symbol×direction×author）
  ├─ Confidence Engine     5特徴量加重平均（ルールベース）
  └─ Claude AI Engine      ルールベース結果を補強・最終判断

実行層
  ├─ Telegram通知          検出時に即送信（チャート画像付き）
  └─ MT5 EA (XAU/USD)      HTTP API ブリッジで自動執行
                            execute → ack → outcomes 自動記録

学習層
  └─ Daily Summary         毎日 04:00 JST に統計再計算
```

---

## 初回セットアップ（Mac前提）

詳細は [docs/MAC_SETUP.md](docs/MAC_SETUP.md) を参照。最低限の流れ:

```bash
# 1. clone & 依存関係
git clone https://github.com/mototsugu-ando-dev/trading-signal-watcher.git
cd trading-signal-watcher
./scripts/setup.sh

# 2. .env を編集（X API / Telegram / API_TOKEN）
cp .env.example .env
vi .env

# 3. セットアップ検証
npm run setup-check

# 4. 監視アカウント追加
npm run cli -- accounts add @syo_fxbtc
npm run cli -- accounts add @MUROxFX

# 5. 起動
npm run start

# 6. MT5側のEA配置（docs/MAC_SETUP.md の MT5 セクション参照）
```

---

## 主要ファイル

```
src/
├── index.ts                エントリポイント（cron常駐 + APIサーバ）
├── cli.ts                  CLI（accounts / signals / outcome / openchat / stats）
├── config.ts               .env 読み込み
├── api/
│   └── server.ts           HTTP API（MT5 EA + OpenChatヘルパー連携）
├── ai/
│   └── claude.ts           Anthropic SDK ラッパ（コスト上限・フォールバック）
├── db/
│   ├── connection.ts       sql.js 接続
│   ├── schema.ts           マイグレーション
│   └── repositories/
│       ├── tweets.ts
│       ├── signals.ts      MT5連携用 status 拡張済
│       ├── evaluations.ts
│       ├── notifications.ts
│       ├── outcomes.ts
│       ├── fetch-state.ts
│       ├── open-chat.ts    Phase 2新規
│       └── stats.ts        Phase 2新規（winrate集計）
├── x/                      X監視
├── signals/                ルールベース抽出
├── openchat/
│   └── classifier.ts       Phase 2新規（OpenChat分類器）
├── scoring/
│   └── confidence.ts       Phase 2本実装（5特徴量加重平均）
├── rag/
│   └── search.ts           類似シグナル検索
├── notify/                 Telegram / LINE
├── tradingview/            Playwright チャートキャプチャ
├── backup/                 GitHub backupブランチへの定期push
└── scheduler/
    ├── runner.ts           ① X取得 → 抽出 → スコアリング → Claude → 通知
    └── daily-summary.ts    Phase 2新規（pattern_stats更新）

mt5/
└── TradingSignalExecutor.mq5    MT5 EA（自動執行）

scripts/
├── setup.sh                依存関係インストール
├── setup-check.ts          セットアップ検証
├── backup.sh               GitHub backupブランチへpush
├── test-*.ts               各機能単体テスト
└── mac/
    ├── openchat-clipboard-watcher.sh    クリップボード監視
    └── openchat-ingest.sh               単発投入
```

---

## DBスキーマ（Phase 2）

| テーブル | 役割 | 冪等キー |
|---|---|---|
| `tweets` | 取得した全X投稿 | `id (PK)` |
| `signals` | エントリー抽出結果 + MT5実行ステータス | `tweet_id (UNIQUE)` |
| `evaluations` | スコアリング・Claude判定結果 | - |
| `notifications` | 通知履歴 | `evaluation_id (UNIQUE)` |
| `outcomes` | トレード結果 | `signal_id (UNIQUE)` |
| `fetch_state` | X since_id 管理 | `account (PK)` |
| `open_chat_log` | LINE OpenChatログ | `source_message_id (UNIQUE)` |
| `pattern_stats` | 日次サマリキャッシュ | `(bucket_type, bucket_key)` |

---

## 主要コマンド

```bash
# 監視アカウント管理
npm run cli -- accounts list
npm run cli -- accounts add @syo_fxbtc
npm run cli -- accounts disable @MUROxFX

# シグナル一覧
npm run cli -- signals list --limit 30

# OpenChat
npm run cli -- openchat ingest --message "XAUUSD ショート" --sender 配信者A
npm run cli -- openchat classify --message "GO!!!4673"
npm run cli -- openchat list --category ENTRY
npm run cli -- openchat senders

# 統計
npm run cli -- stats authors --days 60

# トレード結果記録（手動・MT5未稼働時のフォールバック）
npm run cli -- outcome 12 --tp --pnl 20

# 単発テスト
npm run cli -- run-once

# 日次サマリ手動実行
npm run cli -- daily-summary

# pm2 操作
npm run start
npm run logs
npm run status
npm run stop
npm run restart
```

---

## HTTP API エンドポイント

すべて `X-API-KEY: <API_TOKEN>` ヘッダ必須（`/api/health` 除く）。
ベースURL: `http://127.0.0.1:3000`

| メソッド | パス | 用途 |
|---|---|---|
| GET | `/api/health` | 生存確認 |
| GET | `/api/signals/pending` | EAがPENDING一覧をポーリング |
| POST | `/api/signals/:id/ack` | EA: 発注成功/失敗を通知 |
| POST | `/api/outcomes` | EA: クローズを通知 |
| POST | `/api/openchat/ingest` | Macヘルパー: OpenChatメッセージ投入 |

---

## MT5自動執行

詳細は [docs/MT5_SETUP.md](docs/MT5_SETUP.md) を参照。

EAは `mt5/TradingSignalExecutor.mq5`。10秒間隔でNode.jsをポーリングし、`evaluations.decision='NOTIFY'` のシグナルをXAU/USDで自動執行する。

主要パラメータ:
- `InpServerUrl`: `http://127.0.0.1:3000`
- `InpApiToken`: `.env` の `API_TOKEN` と同じ値
- `InpFixedLot`: 既定 `0.01`
- `InpSymbolFilter`: `XAUUSD`

---

## トラブルシューティング

| 症状 | 確認 |
|---|---|
| 通知が来ない | `npm run logs` でエラー確認、`npm run setup-check` |
| `signals/pending` が空 | `npm run cli -- signals list` で `status` 列確認 |
| EAが「auto trading disabled」 | MT5ツールバーの「アルゴリズム取引」がON か |
| EAが`WebRequest`失敗 | MT5の許可URL設定で `http://127.0.0.1:3000` 追加 |
| OpenChat受信されない | クリップボード監視常駐確認 / `.env`のAPI_TOKEN確認 |
| Claude応答パース失敗 | `evaluations.market_context_json.claude.raw` で生応答確認 |

---

## Phase 2 アーキテクチャ詳細

詳細は [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) を参照。
