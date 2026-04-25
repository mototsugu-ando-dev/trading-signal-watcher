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

  await saveDb()
  log.success('DBマイグレーション完了（6テーブル）')
}
