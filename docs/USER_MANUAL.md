# trading-signal-watcher 操作説明書

Idesignaz555 様向け。第1段階（環境構築＋ペーパートレード検証）の操作マニュアル。

---

## 1. このシステムは何ができるか

主な機能は以下の3つです。

1. **X監視・シグナル通知**: 指定したXアカウントを5〜15分間隔で監視し、エントリーシグナル（ロング/ショート）を含む投稿を検出するとLINE / Telegramに通知します。
2. **ゾーン分析 → Pine Script生成**: X投稿のテキストから Buy Zone / Sell Zone / TP / SL を構造化し、TradingView用の描画コード（Pine Script v6）を自動生成します。ゾーン抽出は claude.ai のサブスクを使う運用です（API課金なし）。
3. **勝率・期待値レポート**: 蓄積したシグナルに対して outcome（TP到達 / SL到達）を記録し、配信者別の勝率と期待値を集計します。

実際の発注は手動です（自動執行は MT5 EA 経由で別途設定可能）。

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

### 勝率・期待値レポート

直近90日のシグナルから配信者別の勝率と期待値を表示します。

```bash
npm run cli -- stats report --days 90 --rr 2.0
```

- `--days N`: 集計期間（日数）
- `--rr N`: リスクリワード比率（デフォルト 2.0）。期待値計算に使用
- 期待値が 0 より大きければ長期的にプラス

### ゾーン分析履歴の確認

```bash
npm run cli -- zones list --limit 20
```

## 5. ゾーン分析機能（X投稿 → Pine Script）

X投稿の文章からゾーン情報を抽出し、TradingViewに貼り付け可能な描画コードを生成します。

### 全体フロー

```
[X投稿テキスト]
   ↓ ステップ1: zones prompt でプロンプト生成
[claude.ai に貼り付け（手動）]
   ↓ ステップ2: claude.ai がJSONを返す
[zones from-json でJSON → Pine Script]
   ↓ output/pine/ に .pine ファイル保存
[TradingView の Pine Script エディタに貼り付け]
```

### ステップ1: claude.ai用プロンプト生成

X投稿を `tweet.txt` などのテキストファイルに保存してから:

```bash
npm run cli -- zones prompt --text-file tweet.txt
```

ターミナルに表示されたプロンプト全文をコピーし、claude.ai に貼り付けてください。

短文の場合はインライン指定も可能（複数行は `--text-file` 推奨）:

```bash
npm run cli -- zones prompt --text "XAUUSD ロング 4520-4530 SL 4500"
```

### ステップ2: claude.aiが返すJSON例

```json
{
  "buy_zone": [4518, 4530],
  "sell_zones": [[4584, 4588], [4537, 4541]],
  "tp": null,
  "sl": null
}
```

### ステップ3: JSON → Pine Script生成

```bash
npm run cli -- zones from-json --json '{"buy_zone":[4518,4530],"sell_zones":[[4584,4588]],"tp":null,"sl":null}' --pair XAUUSD
```

オプション:
- `--pair XAUUSD`: 通貨ペア（デフォルト XAUUSD）
- `--tweet-id ID`: 元投稿のIDを紐付け
- `--no-save`: ファイル保存せず標準出力のみ

実行すると `output/pine/<PAIR>_<TIMESTAMP>.pine` ファイルが生成されます。

### ステップ4: TradingViewに貼り付け

1. TradingViewでチャートを開く
2. 画面下部の「Pine Editor」を開く
3. 生成された `.pine` ファイルの中身を貼り付け
4. 「チャートに追加」をクリック

Buy Zone（緑）、Sell Zone（赤）、TP・SLライン（指定があれば）が描画されます。

## 6. Claude Code を使った操作

ターミナルで `claude` と打てば Claude Code が起動します。以下のように日本語で指示できます。

| やりたいこと | 指示例 |
|---|---|
| 状態確認 | `pm2 status を確認して` |
| 監視アカウント追加 | `@new_trader を監視対象に追加して` |
| シグナル一覧 | `直近10件のエントリーシグナルを見せて` |
| ログ確認 | `直近のログでエラーが出ていないか確認して` |
| ゾーン分析 | `tweet.txtを使ってゾーン抽出のプロンプトを出して` |
| 勝率レポート | `直近30日の勝率と期待値を見せて` |

## 7. .env ファイルの中身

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

# Anthropic（説明文生成用 / 任意）
ANTHROPIC_API_KEY=...

# MT5自動執行（任意）
MT5_LOGIN=...
MT5_PASSWORD=...
MT5_SERVER=...
```

このファイルが流出すると課金に直結するため、絶対に他人に見せないでください。GitHubには .gitignore で除外されています。

ゾーン分析機能は claude.ai のサブスクで運用するため Anthropic API キーは不要です。

## 8. 起動時の自動立ち上げ

Mac再起動後、自動でプロセスが復活するように設定済み。

```bash
pm2 startup    # 自動起動を有効化
pm2 save       # 現在のプロセス状態を保存
```

念のためMac再起動後に `pm2 status` を確認してください。

## 9. スリープ無効化

24時間動作させるため Mac のスリープを無効化しています:

```bash
sudo pmset -a sleep 0
```

ディスプレイのスリープは有効のままで構いません:

```bash
sudo pmset -a displaysleep 10  # 10分でディスプレイのみオフ
```

ディスプレイOFF状態でも処理は継続します。

## 10. データベース（履歴）の場所

```
~/trading-signal-watcher/data/db.sqlite
```

DBの中身を確認したい場合は SQLite ブラウザ（DB Browser for SQLite等）で開けます。

## 11. テーブル構成

| テーブル | 内容 |
|---|---|
| tweets | 取得した全ツイート |
| signals | エントリーシグナルとして抽出されたもの |
| evaluations | スコアリング結果・LLM判定結果 |
| notifications | 通知履歴 |
| outcomes | トレード結果（手動入力 / MT5から自動記録） |
| fetch_state | 取得状態（since_id 等） |
| open_chat_log | LINE OpenChat投稿の分類ログ |
| pattern_stats | 配信者×シグナルパターンの集計 |
| zone_analyses | ゾーン分析結果（Buy/Sell Zone, TP, SL, Pine Scriptパス） |

## 12. トラブルシューティング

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
pm2 start ~/trading-signal-watcher/ecosystem.config.cjs
pm2 save
```

### X API のレート制限エラー

監視間隔を `*/5` から `*/15` に伸ばす:

```bash
npm run cli -- config set interval 15
```

## 13. GitHub バックアップ

PC移行時はGitHubから clone するだけで復元できます:

```bash
cd ~
git clone <YOUR_REPO_URL> trading-signal-watcher
cd trading-signal-watcher
npm install
cp .env.backup .env  # 別途保管した .env を配置
npm run db:restore   # 別途保管したDBバックアップを配置
pm2 start ecosystem.config.cjs
pm2 save
```

`.env` と `data/db.sqlite` は GitHub には含まれません（手動でバックアップ管理）。

## 14. 運用のヒント

蓄積データを活かすために以下を継続してください。

- outcomes テーブルへの勝敗記録（手動 or MT5自動連携）
- `npm run cli -- stats report` で配信者別の期待値を定期確認
- ゾーン分析履歴は `output/pine/` 配下に蓄積されます（GitHubには含めません）

## 15. サポート

ご購入から7日間は質問・微調整サポート対応します。

それ以降の修正・機能追加は、ココナラ DM または追加発注でご相談ください。
