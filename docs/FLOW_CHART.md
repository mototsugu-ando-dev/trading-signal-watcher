# 自動売買シグナル監視フローチャート

## 全体フロー（俯瞰）

```mermaid
flowchart TD
    Start([cron: 15分ごと起動]) --> Fetch[① X差分取得<br/>@syo_fxbtc / @MTROxFX<br/>since_id以降のみ]
    Fetch --> SaveTweets[(tweets<br/>テーブル保存)]
    SaveTweets --> NewCheck{新規<br/>ツイート<br/>あり?}
    NewCheck -->|No| End1([終了])
    NewCheck -->|Yes| Extract[② ルールベース抽出<br/>正規表現]

    Extract --> MatchCheck{エントリー<br/>パターン<br/>マッチ?}
    MatchCheck -->|No| End2([終了])
    MatchCheck -->|Yes| SaveSignal[(signals<br/>テーブル保存)]

    SaveSignal --> Score[③ スコアリング]
    Score --> RAG[RAG: 過去類似パターン検索]
    RAG --> Confidence[信頼度算出 0.0-1.0]

    Confidence --> Decision{判定}
    Decision -->|≥0.7| Notify[NOTIFY]
    Decision -->|0.4-0.7| Review[MANUAL_REVIEW]
    Decision -->|<0.4| Skip[SKIP]

    Notify --> LLM[④ LLM説明生成]
    Review --> LLM
    Skip --> End3([終了])

    LLM --> Format[⑤ 通知本文生成<br/>信頼度・根拠付き]
    Format --> DupCheck{重複<br/>チェック}
    DupCheck -->|送信済| End4([スキップ])
    DupCheck -->|未送信| Send[⑥ Telegram送信]

    Send --> Receive[Mac/スマホで通知受信]
    Receive --> Human[人間: エントリー判断]
    Human --> Manual[手動でGate.io等で発注]
    Manual --> Outcome[結果を outcome 記録]
    Outcome --> NextBatch[次回バッチへ<br/>学習サイクル]

    style Start fill:#e1f5ff,stroke:#01579b
    style Notify fill:#c8e6c9,stroke:#2e7d32
    style Review fill:#fff9c4,stroke:#f57f17
    style Skip fill:#ffccbc,stroke:#bf360c
    style Send fill:#e8f5e9,stroke:#1b5e20
    style Human fill:#f3e5f5,stroke:#6a1b9a
```

---

## テキスト版フロー（参考用）

```
┌─────────────────────────────────────────┐
│ [Cron: 15分ごと起動]                      │
└──────────────────┬──────────────────────┘
                   ↓
┌─────────────────────────────────────────┐
│ ① X差分取得                               │
│   - @syo_fxbtc / @MTROxFX                │
│   - since_id以降のみ取得（API課金最小化） │
│   - exclude=replies,retweets             │
└──────────────────┬──────────────────────┘
                   ↓
            [tweets テーブル]
                   ↓
              新規あり？──No→ 終了
                  Yes
                   ↓
┌─────────────────────────────────────────┐
│ ② ルールベース抽出                         │
│   正規表現で:                             │
│   - 通貨ペア（XAU/USD等）                 │
│   - 方向（LONG/SHORT）                   │
│   - 価格・TP・SL                          │
└──────────────────┬──────────────────────┘
                   ↓
              マッチ？──No→ 終了
                  Yes
                   ↓
            [signals テーブル]
                   ↓
┌─────────────────────────────────────────┐
│ ③ スコアリング                             │
│   - トレーダー過去勝率                    │
│   - 銘柄×トレーダー勝率                   │
│   - 時間帯一致                            │
│   - RAG類似パターン勝率                   │
│   → 信頼度 0.0〜1.0                      │
└──────────────────┬──────────────────────┘
                   ↓
┌─────────────────────────────────────────┐
│ ④ 判定ルーティング                         │
│   ≥0.7    → NOTIFY                      │
│   0.4-0.7 → MANUAL_REVIEW               │
│   <0.4    → SKIP（終了）                │
└──────────────────┬──────────────────────┘
                   ↓
            [evaluations テーブル]
                   ↓
┌─────────────────────────────────────────┐
│ ⑤ LLM説明生成                             │
│   「なぜ通知するか」の根拠を生成           │
└──────────────────┬──────────────────────┘
                   ↓
┌─────────────────────────────────────────┐
│ ⑥ Telegram通知                            │
│   - 冪等性チェック（重複防止）            │
│   - sendMessage API                      │
└──────────────────┬──────────────────────┘
                   ↓
          [notifications テーブル]
                   ↓
        ┌──────────┴──────────┐
        ↓                     ↓
   [Macアプリ]            [スマホアプリ]
   Telegram for Mac       Telegram Mobile
        ↓                     ↓
        └──────────┬──────────┘
                   ↓
        【人間】 エントリー判断
                   ↓
        手動でGate.io等で発注
                   ↓
        outcome を CLI で記録
        npm run cli -- outcome <id> --tp/--sl
                   ↓
            [outcomes テーブル]
                   ↓
          次回バッチで RAG が活用
          （学習サイクル）
```

---

## データフロー（テーブル間関係）

```mermaid
erDiagram
    fetch_state ||--o{ tweets : "監視対象"
    tweets ||--o| signals : "1ツイート→1シグナル(冪等)"
    signals ||--|| evaluations : "1シグナル→1評価"
    evaluations ||--o| notifications : "1評価→1通知(冪等)"
    signals ||--o| outcomes : "1シグナル→1結果"

    fetch_state {
        TEXT account PK "@syo_fxbtc"
        TEXT user_id "X user ID キャッシュ"
        TEXT last_tweet_id "since_id"
        INT enabled
    }

    tweets {
        TEXT id PK "X tweet ID(冪等)"
        TEXT author_handle
        TEXT text
        TEXT posted_at
        INT like_count
    }

    signals {
        INT id PK
        TEXT tweet_id UK "冪等キー"
        TEXT symbol "XAU/USD"
        TEXT direction "LONG/SHORT"
        REAL entry_price
        REAL tp
        REAL sl
    }

    evaluations {
        INT id PK
        INT signal_id FK
        REAL final_confidence
        TEXT decision "NOTIFY/SKIP/MANUAL_REVIEW"
        TEXT reasoning
    }

    notifications {
        INT id PK
        INT evaluation_id UK "冪等キー"
        TEXT channel "TELEGRAM"
        TEXT status "SENT/FAILED"
        TEXT sent_at
    }

    outcomes {
        INT id PK
        INT signal_id UK "冪等キー"
        INT hit_tp
        INT hit_sl
        REAL pnl_pips
    }
```

---

## 通知チャネル構成（Telegram確定）

```
[Mac 常駐プロセス]
         ↓ Telegram Bot API (sendMessage)
[Telegram サーバー]
         ↓
    ┌────┴────┐
    ↓         ↓
[Telegram   [Telegram
 for Mac]    Mobile]
   ↑           ↑
   └────同期───┘
   （同一アカウント）
```

### Mac側のセットアップ

1. **Telegram for Mac インストール**
   - Mac App Store で「Telegram」検索（推奨）
   - または https://desktop.telegram.org/

2. **Bot作成**
   - Telegramで `@BotFather` を検索 → 開始
   - `/newbot` コマンド → Bot名・ユーザー名を設定
   - 表示されたトークンを `.env` の `TELEGRAM_BOT_TOKEN` に設定

3. **chat_id 取得**
   - 通知を受け取りたいグループ or 個別チャットを作成
   - 作成したBotをグループに追加（個別の場合は何かメッセージ送る）
   - ブラウザで `https://api.telegram.org/bot<TOKEN>/getUpdates` にアクセス
   - `chat.id` の値（負の整数 or 正の整数）を `.env` の `TELEGRAM_CHAT_ID` に設定

4. **テスト**
   ```bash
   npm run test:notify
   ```
   → Mac/スマホ両方で通知受信できることを確認

### スマホとの同期

Telegramは同一アカウントの全デバイスに自動同期されるため:
- Macで設定 → スマホでも同じ通知が届く
- スマホで設定 → Macでも同じ通知が届く
- 既読状態も同期

外出時にスマホで通知 → 帰宅後にMacで詳細確認、という運用が可能。

---

## 障害時の挙動

```mermaid
flowchart LR
    A[障害発生] --> B{障害種別}
    B -->|X API制限| C[次回まで待機<br/>取得間隔自動延長]
    B -->|Telegram失敗| D[3回リトライ<br/>→FAILED記録<br/>→次回再送]
    B -->|プロセスクラッシュ| E[pm2 自動再起動<br/>since_idで取りこぼし回収]
    B -->|Mac再起動| F[launchd 自動起動<br/>since_idで取りこぼし回収]
    B -->|DB破損| G[日次バックアップから復元]
```

すべての処理は冪等性を保つため、障害復旧後の再実行で重複は発生しない。
