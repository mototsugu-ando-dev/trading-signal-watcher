# アーキテクチャ詳細

## 全体データフロー

```
[X (@syo_fxbtc, @MTROxFX)]    [LINE OpenChat]
        │                            │
        │ 15分間隔ポーリング          │ Macヘルパー（クリップボード監視 / 単発投入）
        ▼                            ▼
   src/x/monitor.ts          POST /api/openchat/ingest
        │                            │
        ▼                            ▼
   tweets テーブル            open_chat_log テーブル
        │
        ▼ src/signals/extractor.ts (正規表現抽出)
   signals テーブル (status=PENDING)
        │
        ▼ src/scoring/confidence.ts (5特徴量加重平均)
        ├─ trader_overall          weight 0.30
        ├─ trader_symbol_direction weight 0.20
        ├─ hour_bucket             weight 0.15
        ├─ direction               weight 0.10
        └─ rag_similar             weight 0.25
        │
        ▼ src/ai/claude.ts (Claude AI Engine: optional)
        │   ルールベース信頼度を ±0.3 で補強
        │
        ▼ runner.ts: decideRouting() → NOTIFY / MANUAL_REVIEW / SKIP
        │
        ├─ SKIP    → status=SKIPPED, 通知なし
        ├─ MANUAL_REVIEW → 通知のみ（MT5に流さない、status=SKIPPED）
        └─ NOTIFY  → 通知 + MT5 EA が pending エンドポイントから拾う
                                                     │
                                                     ▼
                          MT5 EA: WebRequest → OrderSend
                                                     │
                                                     ├─ ack: status=EXECUTED
                                                     └─ クローズ検知: outcomes記録 + status=CLOSED
                                                     │
                                                     ▼
                              outcomes が daily-summary で集計
                              → pattern_stats 更新
                              → 次回判断の特徴量として参照
```

## 主要コンポーネント

### Data Sources

#### X (Twitter)
- ファイル: `src/x/client.ts`, `src/x/monitor.ts`
- OAuth 1.0a で認証
- since_id 差分取得（重複排除）
- アカウントは `fetch_state` テーブルで管理
- 15分間隔（cron `*/15 * * * *`）で `runScrape()` 実行

#### LINE OpenChat
- 公式APIではOpenChatに参加できないため、Mac側ヘルパー経由で取り込み
- `scripts/mac/openchat-clipboard-watcher.sh`: クリップボード監視
- `scripts/mac/openchat-ingest.sh`: 単発投入（Shortcuts等から）
- POST `/api/openchat/ingest` に送信 → `open_chat_log` 保存

### Signal Extraction

#### X用
- ファイル: `src/signals/extractor.ts`
- 正規表現で以下を抽出:
  - 通貨ペア（XAUUSD, USDJPY等）
  - 方向（LONG/SHORT）
  - エントリー価格、TP、SL

#### OpenChat用
- ファイル: `src/openchat/classifier.ts`
- メッセージを 4 カテゴリに分類:
  - `PRE_ENTRY`: "Ready~~~Buy" など準備宣言
  - `ENTRY`: 価格・SL・TP情報
  - `RESULT`: TP達成・SL hit・損益
  - `OTHER`: 雑談など
- 構造化フィールドも抽出（symbol/direction/entryPrice/tp/sl）

### Knowledge Base (SQLite)

| テーブル | 内容 |
|---|---|
| `tweets` | X投稿の生データ |
| `signals` | 抽出済みシグナル + MT5実行ステータス |
| `evaluations` | スコアリング結果 + Claude判定 + market_context_json |
| `notifications` | 通知履歴（冪等） |
| `outcomes` | トレード結果（hit_tp / hit_sl / pnl） |
| `fetch_state` | X since_id 管理 |
| `open_chat_log` | OpenChatログ |
| `pattern_stats` | 日次サマリのキャッシュ |

`signals` の status 遷移:
```
PENDING (初期) → EXECUTED (EA発注成功) → CLOSED (クローズ完了)
              \→ FAILED (EA発注失敗)
              \→ SKIPPED (SKIP/MANUAL_REVIEW判定で除外)
```

### Pattern Learner

#### Stats Repository (`src/db/repositories/stats.ts`)
- `getAuthorWinrate()`: 配信者総合勝率
- `getAuthorSymbolDirectionWinrate()`: 配信者×銘柄×方向 クロス
- `getHourBucketWinrate()`: 時間帯別勝率（JST 0-23）
- `getDayOfWeekWinrate()`: 曜日別勝率
- `getDirectionWinrate()`: LONG/SHORT別勝率
- `listAuthorSummaries()`: 配信者一覧（CLI用）

すべて MIN_SAMPLE_SIZE=5 件未満は `winRate=null` を返す（過剰反応防止）。

#### RAG Search (`src/rag/search.ts`)
- 同一 symbol + direction + lookbackDays 期間内
- author 軸 / hour bucket 軸での絞り込み統計も併算
- `samples` 配列で生データも返却（プロンプト用）

### Confidence Engine

ファイル: `src/scoring/confidence.ts`

5特徴量を加重平均:

| 特徴量 | 重み |
|---|---|
| trader_overall | 0.30 |
| trader_symbol_direction | 0.20 |
| hour_bucket | 0.15 |
| direction | 0.10 |
| rag_similar | 0.25 |

データ不足の特徴量は計算から除外し、有効重みで再正規化。
有効重み合計が 0.5 未満なら、結果を 0.5（ニュートラル）方向に減衰（過剰反応防止）。

### AI Decision Engine (Claude)

ファイル: `src/ai/claude.ts`

- `ANTHROPIC_ENABLED=true` のときのみ呼び出し
- 入力: ルールベース信頼度 + 特徴量 + 類似サンプル + OpenChatコンテキスト
- 出力: `{decision, confidenceAdjustment, reasoning}`
- API失敗・パース失敗・コスト上限到達時はフォールバック（usedFallback=true）
- フォールバック時は `decision='MANUAL_REVIEW'`, `confidenceAdjustment=0`
- 1日のコスト上限: `ANTHROPIC_DAILY_LIMIT_USD`（既定 $1.0）

### Decision Routing

ファイル: `src/scheduler/runner.ts`

```
adjustedConfidence = ruleBasedConfidence + claude.confidenceAdjustment
            （Claude無効時は素のruleBased）

decision = adjustedConfidence >= NOTIFY_THRESHOLD ? 'NOTIFY'
         : adjustedConfidence >= REVIEW_THRESHOLD ? 'MANUAL_REVIEW'
         : 'SKIP'

# Claude が SKIP/MANUAL_REVIEW を強制した場合は閾値より優先
```

### Notification

ファイル: `src/notify/*`

- Telegram（既定）/ LINE
- TradingViewスナップショットを画像添付（Telegramのみ）
- `evaluation_id (UNIQUE)` で冪等性保証

### Auto Execution (MT5 EA)

ファイル: `mt5/TradingSignalExecutor.mq5`

- 10秒間隔で `/api/signals/pending` をポーリング
- `OrderSend` 成功時に `/api/signals/:id/ack` でticket通知
- ポジションクローズ検知時に `/api/outcomes` で結果通知
- EA再起動時に既存ポジション（`comment="sigid=X"`）を自動復元

### Continuous Learning

ファイル: `src/scheduler/daily-summary.ts`

- 毎日 04:00 JST 実行
- `pattern_stats` テーブルを再計算
- 配信者別 / 時間帯別の勝率を保存
- 次回スコアリング時の参照を高速化

## クロスプラットフォーム設計

開発: Windows / 本番: Mac で動作。

- パス: `path.join` 統一、ハードコード回避
- シェルスクリプト: `*.sh` は LF 改行（`.gitattributes` で強制）
- 実行ビット: scripts/*.sh は 100755 で git に登録
- MT5 EA: Mac はネイティブ版がないため Wine/CrossOver/Parallels/VPS 経由
- LINE 受信: クリップボード監視（Mac）方式

## セキュリティ

- API は `127.0.0.1` のみ listen（外部公開しない）
- `X-API-KEY` ヘッダ認証必須
- API_TOKEN は `.env` で管理、16文字以上をrequired
- すべての SQL はパラメータバインド
- secrets はログに出力しない設計

## 監視・運用

- ログ: pm2 + console.log（タイムスタンプ付き）
- DB バックアップ: 毎日 03:00 JST に GitHub `backup` ブランチへ push
- 日次サマリ: 04:00 JST に `pattern_stats` 更新
- `npm run setup-check` で動作前の総合チェック
