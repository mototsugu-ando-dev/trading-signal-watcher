# MT5 EA セットアップガイド

## 前提

- MT5 ターミナル（Mac の場合は CrossOver / Parallels Desktop / VPS 経由）
- ブローカー口座（XAU/USD が取引可能なところ。デモ口座可）
- Node.js 側のサーバが `npm run start` で起動済み
- `.env` の `API_TOKEN` を控えてある

## 1. EA ファイル配置

MT5 メニューから:

```
ファイル → データフォルダを開く
```

開いたフォルダの `MQL5/Experts/` に `mt5/TradingSignalExecutor.mq5` をコピー。

## 2. コンパイル

MT5 のナビゲーター → `エキスパートアドバイザ` を右クリック → `更新`。

`TradingSignalExecutor` を右クリック → `修正` → MetaEditor が開く → **F7** でコンパイル。
「0 errors, 0 warnings」になればOK。

## 3. WebRequest 許可URL設定

MT5 メニューから:

```
ツール → オプション → エキスパートアドバイザ タブ
```

- 「アルゴリズム取引を許可する」にチェック
- 「DLL の使用を許可する」にチェック
- 「次のURLのWebRequestを許可する」にチェックを入れて、URL欄に追加:

  ```
  http://127.0.0.1:3000
  ```

OK で保存。

## 4. ツールバーの「アルゴリズム取引」を ON

MT5 上部ツールバーの **「アルゴリズム取引」** ボタンをクリックしてONにする。
ON状態は「緑の三角」、OFF状態は「赤い四角」で見分ける。

OFFのままだと EA 内で `OrderSend` が `retcode=10027 auto trading disabled by client` で失敗します。

## 5. EA をチャートに付ける

1. 気配値ウィンドウで `XAUUSD` を右クリック → `チャートウィンドウ`
2. ナビゲーターから `TradingSignalExecutor` を XAUUSD チャートにドラッグ&ドロップ
3. 設定ダイアログ:

   **「全般」タブ**:
   - 「アルゴリズム取引を許可する」チェック
   - 「DLL の使用を許可する」チェック

   **「パラメータ」タブ**:

   | パラメータ | 値 |
   |---|---|
   | `InpServerUrl` | `http://127.0.0.1:3000` |
   | `InpApiToken` | （`.env` の `API_TOKEN` と同じ値） |
   | `InpPollSeconds` | `10` |
   | `InpFixedLot` | `0.01`（必要に応じて変更） |
   | `InpSlippagePts` | `30` |
   | `InpMagic` | `20260429` |
   | `InpSymbolFilter` | `XAUUSD`（ブローカーがサフィックス付きなら要変更） |

4. OK を押す。チャート右上に EA 名 + **ニコちゃんマーク** が出れば動作中。

## 6. 動作確認

ターミナルの「エキスパート」タブに以下のような行が出ているか確認:

```
TradingSignalExecutor 起動: server=http://127.0.0.1:3000 poll=10s lot=0.01 recovered=0
```

## 7. 手動テスト発注

Node.js 側でテストシグナルを投入:

```bash
npx tsx scripts/inject-test-signal.ts --no-tpsl
```

10秒以内にEAが拾い、MT5の取引タブにポジションが出るはず。確認できたら手動でクローズし、`outcomes` テーブルに記録されるか確認:

```bash
sqlite3 data/db.sqlite "SELECT * FROM outcomes ORDER BY id DESC LIMIT 1"
```

## ブローカー固有の注意

### TitanFX
- XAU/USD は `XAUUSD`（サフィックスなし）
- JPY-Blade口座の場合、PnLは円建てで返る
- デモ口座でも MT5 の挙動は本番と同じ

### XMTrading
- XAU/USD は `XAUUSDm`（マイクロ口座は末尾m）の場合あり。要確認。

## ブローカー切替時のチェック項目

1. シンボル名（`InpSymbolFilter` を要更新）
2. 最小ロット（`InpFixedLot`）
3. ストップレベル（SL/TP の最小距離）
4. WebRequest許可URL設定の再設定（インストール直後はリセット）

## トラブル時

| 症状 | 対処 |
|---|---|
| `auto trading disabled by client` | MT5ツールバーの「アルゴリズム取引」をON |
| `WebRequest GET 失敗` | 許可URL設定で `http://127.0.0.1:3000` を追加 |
| `SymbolSelect 失敗` | 気配値で対象シンボルを「すべて表示」 |
| `signal #X skip: symbol=Y が対象外` | `InpSymbolFilter` がブローカーのシンボル名と一致しているか |
| ポジションは出るが outcomes 来ない | `comment="sigid=X"` フォーマットが保存されているか確認 |
| EA再起動でポジション追跡消失 | 1.0 から `RecoverOpenSignals()` で自動復元（comment必須） |

## ブローカーのMT5アクセス（Macの場合）

Mac はネイティブ版MT5 が存在しないため、以下のいずれか:

1. **CrossOver**: 有料($60前後）。ブローカー公式 .exe を入れて動かす。
2. **Parallels Desktop**: 有料。Windows VMで動かす。安定性が一番高い。
3. **VPS**: AWS Lightsail / さくらVPS などで Windows VPS を立てて MT5 を動かす。
   この場合、Node.js 側は別途立ち上げ、`API_HOST=0.0.0.0` にして VPS から見えるよう設定。

推奨は 1. もしくは 3.（24h稼働の安定性で）。
