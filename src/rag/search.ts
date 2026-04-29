import { getDb } from '../db/connection.js'
import type { SignalRow } from '../db/repositories/signals.js'

const MIN_EVAL_SIZE = 5

export interface SimilarSignalSummary {
  similarCount: number
  evaluatedCount: number
  winRate: number | null
  authorWinRate: number | null
  hourBucketWinRate: number | null
  samples: Array<{
    signalId: number
    tweetId: string
    extractedAt: string
    authorHandle: string
    hitTp: boolean | null
    hitSl: boolean | null
  }>
}

/**
 * 類似シグナル検索（Phase 2-α）。
 *
 * 軸:
 *  - 同一 symbol + direction（基本軸）
 *  - lookbackDays 日以内
 *  - 同一 authorHandle に絞った勝率も併算（authorWinRate）
 *  - 同一 hour bucket（JST時刻）に絞った勝率も併算（hourBucketWinRate）
 */
export async function findSimilarSignals(
  signal: SignalRow,
  options: {
    lookbackDays?: number
    limit?: number
    authorHandle?: string
    hour?: number
  } = {},
): Promise<SimilarSignalSummary> {
  const lookbackDays = options.lookbackDays ?? 30
  const limit = options.limit ?? 30

  const db = await getDb()

  const result = db.exec(
    `SELECT s.id, s.tweet_id, s.extracted_at, t.author_handle,
            o.hit_tp, o.hit_sl
     FROM signals s
     JOIN tweets t ON s.tweet_id = t.id
     LEFT JOIN outcomes o ON s.id = o.signal_id
     WHERE s.symbol = ?
       AND s.direction = ?
       AND s.id != ?
       AND s.extracted_at > datetime('now', ?)
     ORDER BY s.extracted_at DESC
     LIMIT ?`,
    [
      signal.symbol,
      signal.direction,
      signal.id ?? -1,
      `-${lookbackDays} days`,
      limit,
    ],
  )

  if (result.length === 0) {
    return {
      similarCount: 0,
      evaluatedCount: 0,
      winRate: null,
      authorWinRate: null,
      hourBucketWinRate: null,
      samples: [],
    }
  }

  const rows = result[0]?.values ?? []

  let evaluatedCount = 0
  let tpHits = 0

  let authorEval = 0
  let authorTpHits = 0

  let hourEval = 0
  let hourTpHits = 0

  const samples = rows.map((row) => {
    const hitTp = row[4] === null ? null : Number(row[4]) === 1
    const hitSl = row[5] === null ? null : Number(row[5]) === 1
    const author = String(row[3])
    const extractedAtStr = String(row[2])

    const evaluated = hitTp !== null || hitSl !== null
    if (evaluated) {
      evaluatedCount++
      if (hitTp === true) tpHits++
    }

    // author別
    if (options.authorHandle && author === options.authorHandle && evaluated) {
      authorEval++
      if (hitTp === true) authorTpHits++
    }

    // hour bucket別（JST時刻）
    if (options.hour !== undefined && evaluated) {
      const date = new Date(extractedAtStr)
      // SQLiteはUTC、JSTに+9時間
      const jstHour = (date.getUTCHours() + 9) % 24
      if (jstHour === options.hour) {
        hourEval++
        if (hitTp === true) hourTpHits++
      }
    }

    return {
      signalId: Number(row[0]),
      tweetId: String(row[1]),
      extractedAt: extractedAtStr,
      authorHandle: author,
      hitTp,
      hitSl,
    }
  })

  return {
    similarCount: rows.length,
    evaluatedCount,
    winRate: evaluatedCount >= MIN_EVAL_SIZE ? tpHits / evaluatedCount : null,
    authorWinRate: authorEval >= MIN_EVAL_SIZE ? authorTpHits / authorEval : null,
    hourBucketWinRate: hourEval >= MIN_EVAL_SIZE ? hourTpHits / hourEval : null,
    samples,
  }
}
