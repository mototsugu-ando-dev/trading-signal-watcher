# 更新作業 Runbook（代行作業者向け）

クライアントMacで pull → 動作確認まで行う際の手順書。

最終更新: 2026-05-03（commit 4768f12 までを反映）

---

## 0. 作業前確認

クライアントMacにログインしたら最初に確認:

```bash
cd ~/trading-signal-watcher
pwd                                  # パス確認
git remote -v                        # origin が mototsugu-ando-dev/trading-signal-watcher であること
git branch --show-current            # main であること
git status                           # クリーン（uncommitted 変更がない）であること
```

`git status` で未コミットの変更があった場合は中身を確認してから判断する。クライアントが手で何か書き足している可能性があるので、勝手に `git stash` や `git checkout --` で消さない。

```bash
git diff                             # 変更内容を見る
git log --oneline -5                 # 現在のHEADを把握
```

---

## 1. pull 実行

```bash
git fetch origin
git log HEAD..origin/main --oneline  # 取り込まれるコミット一覧を確認
git pull origin main
```

期待されるHEAD: `4768f12 docs: ゾーン分析・勝率レポート機能を取扱説明書に反映`

直近で適用される主なコミット（クライアントMacの状態次第）:
- `4768f12` USER_MANUAL.md 更新
- `bfabe41` zones prompt --text-file オプション追加
- `a8ac0da` ゾーン抽出・Pine Script生成・期待値集計
- `380f6f3` OpenChat RESULT 自動 outcome 記録
- `69e8e00` OpenChat ENTRY → MT5 パイプライン
- `404e3b3` Windows対応クリップボード監視（package.json変更あり）

---

## 2. 依存関係更新

```bash
npm install
```

`404e3b3` 以前にクライアントMacが止まっていた場合に必要。何も変化がなければ即終了する。

---

## 3. マイグレーション確認

DBマイグレーションは pm2 起動時 / CLI実行時に自動で走るが、事前確認したい場合:

```bash
npm run cli -- accounts list
```

ログ末尾に以下が出れば OK（9テーブル目に `zone_analyses` が含まれていること）:

```
✓ DBマイグレーション完了（9テーブル: tweets/signals/evaluations/notifications/outcomes/fetch_state/open_chat_log/pattern_stats/zone_analyses）
```

---

## 4. pm2 再起動

```bash
pm2 restart trading-signal-watcher
pm2 status                           # online であること
pm2 logs trading-signal-watcher --lines 30
```

ログにマイグレーション完了 + cron開始が出ていれば OK。

止まっていた場合:
```bash
npm run start                        # ecosystem.config.cjs から起動
pm2 save
```

---

## 5. 新機能スモークテスト

### 5-1. ゾーン分析プロンプト生成

X投稿テキストをファイルに保存:

```bash
cat > /tmp/tweet.txt << 'EOF'
5/1 ゴールド戦略
Buyzone 4530~4518
Sell 4588~4584
EOF

npm run cli -- zones prompt --text-file /tmp/tweet.txt
```

期待: `=== Claude に貼り付けるプロンプト ===` 以降にプロンプト全文が表示される。

### 5-2. JSON → Pine Script 生成

```bash
npm run cli -- zones from-json --json '{"buy_zone":[4518,4530],"sell_zones":[[4584,4588]],"tp":null,"sl":null}' --pair XAUUSD
```

期待:
- 解析結果が JSON で表示される
- `output/pine/XAUUSD_<TIMESTAMP>.pine` が生成される
- `output/pine/` が存在しない場合は自動作成される

確認:
```bash
ls -la output/pine/
cat output/pine/XAUUSD_*.pine        # buy_low/buy_high/sell1_low等のinput.float行が含まれること
```

### 5-3. ゾーン分析履歴

```bash
npm run cli -- zones list
```

5-2 で投入したレコードが id=1 か後続IDで表示されること。

### 5-4. 勝率レポート

```bash
npm run cli -- stats report --days 90 --rr 2.0
```

データがあれば配信者別の勝率と期待値が表示される。データなしなら「（直近90日のシグナルデータなし）」と出る（エラーではない）。

---

## 6. 既存機能の生存確認

```bash
npm run test:notify                  # Telegramに通知届く
npm run test:x-fetch                 # X取得 7〜8件、エラー0件
npm run cli -- accounts list         # @syo_fxbtc / @MUROxFX が enabled
npm run cli -- signals list --limit 5
```

MT5側はチャート右上のニコちゃんマークと「エキスパート」タブのログを目視確認。

---

## 7. 繰り越し3項目（5,000円合意済み）

クライアントMacでしか確認できない3項目:

### 7-1. Telegram BOT判定

異議申し立て解決状況を確認:
- BotFather (@BotFather) でBot状態を確認
- 解決済みなら `npm run test:notify` で通知届くか
- 未解決なら今日の作業対象外（待ち継続）

### 7-2. TradingViewスナップショット

```bash
npm run test:snapshot
```

期待: TradingViewのスクリーンショットが取得され、`data/screenshots/` 等に保存される。エラー時はログ確認。

### 7-3. GitHubバックアップ自動化

```bash
grep BACKUP_ENABLED .env
```

`BACKUP_ENABLED=true` であること。GitHub認証確認:

```bash
cd ~/trading-signal-watcher
git push --dry-run origin main       # 認証OKかドライラン
```

クライアントのリポジトリ（mototsugu-ando-dev/trading-signal-watcher）への push 権限が必要。SSH鍵 or PAT でセットアップされているか確認。

`scripts/backup.sh` の中身も確認:
```bash
cat scripts/backup.sh
```

cronまたは launchd に登録されているか:
```bash
crontab -l | grep backup
launchctl list | grep -i backup
```

---

## 8. 作業終了時

```bash
pm2 status                           # online を確認
pm2 logs trading-signal-watcher --lines 50  # 直近ログにエラーが出ていないこと
```

クライアントへの引き継ぎコメントが必要な場合は LINE / メール等で報告。

---

## 主なファイルパス（参考）

| 用途 | パス |
|---|---|
| プロジェクト本体 | `~/trading-signal-watcher` |
| .env | `~/trading-signal-watcher/.env` |
| DB | `~/trading-signal-watcher/data/db.sqlite` |
| Pine Script出力 | `~/trading-signal-watcher/output/pine/` |
| pm2設定 | `~/trading-signal-watcher/ecosystem.config.cjs` |
| MT5 EA | MT5データフォルダ `MQL5/Experts/TradingSignalExecutor.mq5` |

---

## トラブル時の連絡先・参考資料

- USER_MANUAL.md: クライアント向け取扱説明書
- README.md: 初回セットアップ手順
- MAC_SETUP.md: Mac固有の設定
- MT5_SETUP.md: MT5 EA設定
- ARCHITECTURE.md: システム構成
