import { getDb } from '../db/connection.js'
import type { SignalRow } from '../db/repositories/signals.js'

export interface SimilarSignalSummary {
  similarCount: number
  evaluatedCount: number
  winRate: number | null
  samples: Array<{
    signalId: number
    tweetId: string
    extractedAt: string
    hitTp: boolean | null
    hitSl: boolean | null
  }>
}

/**
 * 第1段階: SQL キーワード一致による類似シグナル検索。
 *
 * 同一の symbol + direction + author で過去 lookbackDays 日以内に発生した
 * シグナルを取得し、outcomes と JOIN して TP到達率を返す。
 *
 * 後から TF-IDF / ベクトル埋め込みに差し替えるため、
 * 戻り値の SimilarSignalSummary 形は固定する。
 */
export async function findSimilarSignals(
  signal: SignalRow,
  options: { lookbackDays?: number; limit?: number } = {},
): Promise<SimilarSignalSummary> {
  const lookbackDays = options.lookbackDays ?? 30
  const limit = options.limit ?? 20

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
    return { similarCount: 0, evaluatedCount: 0, winRate: null, samples: [] }
  }

  const rows = result[0]?.values ?? []
  let evaluatedCount = 0
  let tpHits = 0

  const samples = rows.map((row) => {
    const hitTp = row[4] === null ? null : Number(row[4]) === 1
    const hitSl = row[5] === null ? null : Number(row[5]) === 1

    if (hitTp !== null || hitSl !== null) evaluatedCount++
    if (hitTp === true) tpHits++

    return {
      signalId: Number(row[0]),
      tweetId: String(row[1]),
      extractedAt: String(row[2]),
      hitTp,
      hitSl,
    }
  })

  return {
    similarCount: rows.length,
    evaluatedCount,
    winRate: evaluatedCount > 0 ? tpHits / evaluatedCount : null,
    samples,
  }
}
