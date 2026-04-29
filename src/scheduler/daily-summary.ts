import { getDb, saveDb } from '../db/connection.js'
import { listAuthorSummaries, getHourBucketWinrate } from '../db/repositories/stats.js'
import { log } from '../logger.js'

/**
 * 日次サマリ: 配信者×総合 / 時間帯別winrate を計算して pattern_stats に保存。
 * 翌日以降のスコアリング時の参照を高速化する。
 */
export async function runDailySummary(): Promise<void> {
  log.info('=== 日次サマリ開始 ===')
  const db = await getDb()

  // INSERT OR REPLACE で UNIQUE(bucket_type, bucket_key) 制約を活用してアトミック更新
  // クラッシュ時もテーブルが空にならない

  // 1. 配信者別総合勝率
  const authors = await listAuthorSummaries({ lookbackDays: 90 })
  for (const a of authors) {
    db.run(
      `INSERT OR REPLACE INTO pattern_stats
        (bucket_type, bucket_key, sample_size, evaluated_count, tp_hits, win_rate, computed_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
      [
        'author_overall',
        a.authorHandle,
        a.total,
        a.evaluated,
        a.tpHits,
        a.winRate,
      ],
    )
  }

  // 2. 時間帯別勝率（24bucket）
  for (let hour = 0; hour < 24; hour++) {
    const r = await getHourBucketWinrate(hour, { lookbackDays: 60 })
    db.run(
      `INSERT OR REPLACE INTO pattern_stats
        (bucket_type, bucket_key, sample_size, evaluated_count, tp_hits, win_rate, computed_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
      [
        'hour_overall',
        String(hour),
        r.sampleSize,
        r.evaluatedCount,
        r.tpHits,
        r.winRate,
      ],
    )
  }

  // 古いキャッシュ（24時間以上前）を削除（差分置換ではないが、消えても再計算されるので問題なし）
  db.run(`DELETE FROM pattern_stats WHERE computed_at < datetime('now', '-2 days')`)

  await saveDb()
  log.success(`日次サマリ完了: 配信者${authors.length}件 + 24時間帯`)
}
