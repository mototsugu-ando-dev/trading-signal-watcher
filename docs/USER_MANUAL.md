# trading-signal-watcher 操作説明書

Idesignaz555 様向け。第1段階（環境構築＋ペーパートレード検証）の操作マニュアル。

---

## 1. このシステムは何ができるか

X（Twitter）の指定アカウントを定期的に監視し、エントリーシグナル（ロング/ショート）を含む投稿を検出すると、LINE または Telegram に通知します。

**第1段階の役割**: 通知まで。実際の発注は手動で行います。

第2段階（別途）で自動エントリー（Gate.io）を追加実装します。

## 2. システム構成図

```
[X 監視アカウント]
   ↓ 5-15分ごと自動取得
[Mac の常駐プロセス]
   ↓ ツイートを解析
[エントリーシグナル検出]
   ↓ 過去パターン照合（RAG）
[信頼度判定]
   ↓
[LINE / Telegram 通知]
```

## 3. ファイル構成

```
~/trading-signal-watcher/
├── src/                    プログラム本体（編集不要）
├── data/                   データベース・取得画像
├── .env                    APIキー設定（重要・他人に見せないこと）
├── CLAUDE.md               Claude Code 用の操作プロンプト
└── README.md               このマニュアル
```

## 4. 日常の操作

### 状態確認

ターミナルで:

```bash
cd ~/trading-signal-watcher
pm2 status
```

`trading-signal-watcher` が `online` であればOK。

### ログ確認

```bash
pm2 logs trading-signal-watcher
```

リアルタイムでログが流れます。`Ctrl + C` で終了。

### 一時停止

```bash
pm2 stop trading-signal-watcher
```

### 再開

```bash
pm2 start trading-signal-watcher
```

### 監視アカウントの追加

ターミナルで:

```bash
cd ~/trading-signal-watcher
npm run cli -- accounts add @アカウント名
```

すぐに次回のスクレイプから対象になります。

### 監視アカウントの削除

```bash
npm run cli -- accounts disable @アカウント名
```

### 過去シグナル一覧の確認

```bash
npm run cli -- signals list
```

## 5. Claude Code を使った操作

ターミナルで `claude` と打てば Claude Code が起動します。以下のように日本語で指示できます。

| やりたいこと | 指示例 |
|---|---|
| 状態確認 | `pm2 status を確認して` |
| 監視アカウント追加 | `@new_trader を監視対象に追加して` |
| シグナル一覧 | `直近10件のエントリーシグナルを見せて` |
| ログ確認 | `直近のログでエラーが出ていないか確認して` |
| 設定変更 | `通知間隔を15分から10分に変更して` |

## 6. .env ファイルの中身

`~/trading-signal-watcher/.env` ファイル（他人に見せない）:

```
# X API（必須）
TWITTER_API_KEY=...
TWITTER_API_SECRET=...
TWITTER_ACCESS_TOKEN=...
TWITTER_ACCESS_SECRET=...

# Telegram（Telegram選択時）
TELEGRAM_BOT_TOKEN=...
TELEGRAM_CHAT_ID=...

# LINE（LINE選択時）
LINE_CHANNEL_SECRET=...
LINE_CHANNEL_ACCESS_TOKEN=...
LINE_TARGET_ID=...

# Anthropic（説明文生成用）
ANTHROPIC_API_KEY=...
```

このファイルが流出すると課金に直結するため、絶対に他人に見せないでください。GitHubには .gitignore で除外されています。

## 7. 起動時の自動立ち上げ

Mac再起動後、自動でプロセスが復活するように設定済み。

```bash
pm2 startup    # 自動起動を有効化
pm2 save       # 現在のプロセス状態を保存
```

念のためMac再起動後に `pm2 status` を確認してください。

## 8. スリープ無効化

24時間動作させるため Mac のスリープを無効化しています:

```bash
sudo pmset -a sleep 0
```

ディスプレイのスリープは有効のままで構いません:

```bash
sudo pmset -a displaysleep 10  # 10分でディスプレイのみオフ
```

ディスプレイOFF状態でも処理は継続します。

## 9. データベース（履歴）の場所

```
~/trading-signal-watcher/data/db.sqlite
```

DBの中身を確認したい場合は SQLite ブラウザ（DB Browser for SQLite等）で開けます。

## 10. テーブル構成

| テーブル | 内容 |
|---|---|
| tweets | 取得した全ツイート |
| signals | エントリーシグナルとして抽出されたもの |
| evaluations | スコアリング結果・LLM判定結果 |
| notifications | 通知履歴 |
| outcomes | トレード結果（手動入力／第2段階で自動化） |
| fetch_state | 取得状態（since_id 等） |

## 11. トラブルシューティング

### 通知が来ない

1. `pm2 status` で online を確認
2. `pm2 logs` でエラー有無を確認
3. `.env` の API キーを確認
4. X API の課金状況を確認（X Developer Portal）

### 同じツイートが何度も来る

- DBに重複防止の冪等キー設定済みなので通常は発生しない
- 発生する場合は `notifications` テーブルの `evaluation_id UNIQUE` 制約を確認

### Mac再起動後に動かない

```bash
pm2 resurrect
```

または:

```bash
pm2 start ~/trading-signal-watcher/ecosystem.config.js
pm2 save
```

### X API のレート制限エラー

監視間隔を `*/5` から `*/15` に伸ばす:

```bash
npm run cli -- config set interval 15
```

## 12. GitHub バックアップ

PC移行時はGitHubから clone するだけで復元できます:

```bash
cd ~
git clone <YOUR_REPO_URL> trading-signal-watcher
cd trading-signal-watcher
npm install
cp .env.backup .env  # 別途保管した .env を配置
npm run db:restore   # 別途保管したDBバックアップを配置
pm2 start ecosystem.config.js
pm2 save
```

`.env` と `data/db.sqlite` は GitHub には含まれません（手動でバックアップ管理）。

## 13. 第2段階に向けた準備

第1段階で1〜4週間ほど運用したあと、以下のデータが揃っていれば第2段階（自動エントリー）に進めます:

- [ ] 50件以上のシグナル蓄積
- [ ] outcomes テーブルへの勝敗記録（手動入力）
- [ ] 各監視アカウントの傾向把握
- [ ] 通知精度（誤検出/見逃し）の評価

第2段階では Gate.io への発注、エントリー後の結果解析、自動学習サイクルを実装予定です。

## 14. サポート

ご購入から7日間は質問・微調整サポート対応します。

それ以降の修正・機能追加は、ココナラ DM または追加発注でご相談ください。
