import { getDb, saveDb } from './connection.js'
import { log } from '../logger.js'

export async function migrate(): Promise<void> {
  const db = await getDb()

  // 1. 生ツイート
  db.run(`
    CREATE TABLE IF NOT EXISTS tweets (
      id              TEXT PRIMARY KEY,
      author_handle   TEXT NOT NULL,
      author_user_id  TEXT,
      text            TEXT NOT NULL,
      posted_at       TEXT NOT NULL,
      fetched_at      TEXT DEFAULT (datetime('now')),
      like_count      INTEGER DEFAULT 0,
      retweet_count   INTEGER DEFAULT 0,
      reply_count     INTEGER DEFAULT 0,
      raw_json        TEXT
    )
  `)

  db.run(`CREATE INDEX IF NOT EXISTS ix_tweets_author ON tweets(author_handle)`)
  db.run(`CREATE INDEX IF NOT EXISTS ix_tweets_posted_at ON tweets(posted_at)`)

  // 2. ルールベース抽出済み信号
  db.run(`
    CREATE TABLE IF NOT EXISTS signals (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      tweet_id        TEXT NOT NULL UNIQUE,
      symbol          TEXT NOT NULL,
      direction       TEXT NOT NULL,
      entry_price     REAL,
      tp              REAL,
      sl              REAL,
      raw_match       TEXT,
      extracted_at    TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (tweet_id) REFERENCES tweets(id)
    )
  `)

  db.run(`CREATE INDEX IF NOT EXISTS ix_signals_symbol ON signals(symbol)`)
  db.run(`CREATE INDEX IF NOT EXISTS ix_signals_direction ON signals(direction)`)

  // signals に status / mt5 関連カラムを追加（既存DB向けの ALTER）
  const signalCols = db.exec(`PRAGMA table_info(signals)`)
  const colNames = new Set<string>(
    (signalCols[0]?.values ?? []).map((r) => String(r[1])),
  )
  if (!colNames.has('status')) {
    db.run(`ALTER TABLE signals ADD COLUMN status TEXT NOT NULL DEFAULT 'PENDING'`)
  }
  if (!colNames.has('status_updated_at')) {
    db.run(`ALTER TABLE signals ADD COLUMN status_updated_at TEXT`)
  }
  if (!colNames.has('mt5_ticket')) {
    db.run(`ALTER TABLE signals ADD COLUMN mt5_ticket INTEGER`)
  }
  if (!colNames.has('executed_price')) {
    db.run(`ALTER TABLE signals ADD COLUMN executed_price REAL`)
  }
  if (!colNames.has('executed_at')) {
    db.run(`ALTER TABLE signals ADD COLUMN executed_at TEXT`)
  }
  db.run(`CREATE INDEX IF NOT EXISTS ix_signals_status ON signals(status)`)

  // 3. スコアリング・LLM結果
  db.run(`
    CREATE TABLE IF NOT EXISTS evaluations (
      id                       INTEGER PRIMARY KEY AUTOINCREMENT,
      signal_id                INTEGER NOT NULL,
      trader_winrate           REAL,
      similar_pattern_count    INTEGER,
      similar_pattern_winrate  REAL,
      market_context_json      TEXT,
      final_confidence         REAL,
      decision                 TEXT,
      reasoning                TEXT,
      evaluated_at             TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (signal_id) REFERENCES signals(id)
    )
  `)

  db.run(`CREATE INDEX IF NOT EXISTS ix_evaluations_signal ON evaluations(signal_id)`)

  // 4. 通知履歴
  db.run(`
    CREATE TABLE IF NOT EXISTS notifications (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      evaluation_id   INTEGER NOT NULL UNIQUE,
      channel         TEXT NOT NULL,
      payload         TEXT NOT NULL,
      status          TEXT NOT NULL,
      sent_at         TEXT,
      error_message   TEXT,
      FOREIGN KEY (evaluation_id) REFERENCES evaluations(id)
    )
  `)

  // 5. トレード結果
  db.run(`
    CREATE TABLE IF NOT EXISTS outcomes (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      signal_id   INTEGER NOT NULL UNIQUE,
      hit_tp      INTEGER,
      hit_sl      INTEGER,
      closed_at   TEXT,
      pnl_pips    REAL,
      notes       TEXT,
      FOREIGN KEY (signal_id) REFERENCES signals(id)
    )
  `)

  // 6. 取得状態
  db.run(`
    CREATE TABLE IF NOT EXISTS fetch_state (
      account          TEXT PRIMARY KEY,
      user_id          TEXT,
      last_tweet_id    TEXT,
      last_fetched_at  TEXT,
      enabled          INTEGER DEFAULT 1
    )
  `)

  // 7. LINE OpenChat ログ（Phase 2）
  db.run(`
    CREATE TABLE IF NOT EXISTS open_chat_log (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      source_message_id   TEXT UNIQUE NOT NULL,
      source_chat         TEXT,
      sender_name         TEXT,
      posted_at           TEXT,
      received_at         TEXT DEFAULT (datetime('now')),
      category            TEXT NOT NULL,
      raw_text            TEXT NOT NULL,
      parsed_json         TEXT,
      linked_signal_id    INTEGER,
      FOREIGN KEY (linked_signal_id) REFERENCES signals(id)
    )
  `)
  db.run(`CREATE INDEX IF NOT EXISTS ix_open_chat_log_category ON open_chat_log(category)`)
  db.run(`CREATE INDEX IF NOT EXISTS ix_open_chat_log_sender ON open_chat_log(sender_name)`)
  db.run(`CREATE INDEX IF NOT EXISTS ix_open_chat_log_posted ON open_chat_log(posted_at)`)

  // 8. パターン統計キャッシュ（Phase 2-δ 日次サマリ用）
  db.run(`
    CREATE TABLE IF NOT EXISTS pattern_stats (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      bucket_type     TEXT NOT NULL,
      bucket_key      TEXT NOT NULL,
      sample_size     INTEGER NOT NULL,
      evaluated_count INTEGER NOT NULL,
      tp_hits         INTEGER NOT NULL,
      win_rate        REAL,
      computed_at     TEXT DEFAULT (datetime('now')),
      UNIQUE(bucket_type, bucket_key)
    )
  `)

  // 9. ゾーン分析結果（TradingView可視化用）
  db.run(`
    CREATE TABLE IF NOT EXISTS zone_analyses (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      tweet_id          TEXT,
      source            TEXT NOT NULL,
      pair              TEXT NOT NULL,
      buy_zone_json     TEXT,
      sell_zones_json   TEXT,
      tp_json           TEXT,
      sl                REAL,
      pine_script_path  TEXT,
      analyzed_at       TEXT DEFAULT (datetime('now'))
    )
  `)
  db.run(`CREATE INDEX IF NOT EXISTS ix_zone_analyses_pair ON zone_analyses(pair)`)
  db.run(`CREATE INDEX IF NOT EXISTS ix_zone_analyses_analyzed_at ON zone_analyses(analyzed_at)`)

  await saveDb()
  log.success('DBマイグレーション完了（9テーブル: tweets/signals/evaluations/notifications/outcomes/fetch_state/open_chat_log/pattern_stats/zone_analyses）')
}
