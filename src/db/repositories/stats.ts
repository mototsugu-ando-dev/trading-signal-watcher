import type { QueryExecResult } from 'sql.js'
import { getDb } from '../connection.js'
import type { Direction } from './signals.js'

const MIN_SAMPLE_SIZE = 5 // この件数未満では winrate を算出しない

export interface WinrateRow {
  sampleSize: number
  evaluatedCount: number
  tpHits: number
  winRate: number | null
}

/**
 * 配信者（authorHandle）別の総合勝率
 */
export async function getAuthorWinrate(
  authorHandle: string,
  options: { lookbackDays?: number } = {},
): Promise<WinrateRow> {
  const lookbackDays = options.lookbackDays ?? 60
  const db = await getDb()

  const result = db.exec(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN o.hit_tp IS NOT NULL OR o.hit_sl IS NOT NULL THEN 1 ELSE 0 END) AS evaluated,
            SUM(CASE WHEN o.hit_tp = 1 THEN 1 ELSE 0 END) AS tp_hits
     FROM signals s
     JOIN tweets t ON s.tweet_id = t.id
     LEFT JOIN outcomes o ON o.signal_id = s.id
     WHERE t.author_handle = ?
       AND s.extracted_at > datetime('now', ?)`,
    [authorHandle, `-${lookbackDays} days`],
  )

  return parseWinrateRow(result)
}

/**
 * 配信者 × symbol × direction クロス集計
 */
export async function getAuthorSymbolDirectionWinrate(
  authorHandle: string,
  symbol: string,
  direction: Direction,
  options: { lookbackDays?: number } = {},
): Promise<WinrateRow> {
  const lookbackDays = options.lookbackDays ?? 60
  const db = await getDb()

  const result = db.exec(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN o.hit_tp IS NOT NULL OR o.hit_sl IS NOT NULL THEN 1 ELSE 0 END) AS evaluated,
            SUM(CASE WHEN o.hit_tp = 1 THEN 1 ELSE 0 END) AS tp_hits
     FROM signals s
     JOIN tweets t ON s.tweet_id = t.id
     LEFT JOIN outcomes o ON o.signal_id = s.id
     WHERE t.author_handle = ?
       AND s.symbol = ?
       AND s.direction = ?
       AND s.extracted_at > datetime('now', ?)`,
    [authorHandle, symbol, direction, `-${lookbackDays} days`],
  )

  return parseWinrateRow(result)
}

/**
 * 時間帯別（hour bucket: 0-23）勝率
 * シグナル発生時刻のJST時刻のhour単位
 */
export async function getHourBucketWinrate(
  hour: number,
  options: { lookbackDays?: number; authorHandle?: string } = {},
): Promise<WinrateRow> {
  const lookbackDays = options.lookbackDays ?? 60
  const db = await getDb()

  const baseSql = `
    SELECT COUNT(*) AS total,
           SUM(CASE WHEN o.hit_tp IS NOT NULL OR o.hit_sl IS NOT NULL THEN 1 ELSE 0 END) AS evaluated,
           SUM(CASE WHEN o.hit_tp = 1 THEN 1 ELSE 0 END) AS tp_hits
    FROM signals s
    JOIN tweets t ON s.tweet_id = t.id
    LEFT JOIN outcomes o ON o.signal_id = s.id
    WHERE CAST(strftime('%H', datetime(s.extracted_at, '+9 hours')) AS INTEGER) = ?
      AND s.extracted_at > datetime('now', ?)`

  const params: Array<string | number> = [hour, `-${lookbackDays} days`]

  let sql = baseSql
  if (options.authorHandle) {
    sql += ` AND t.author_handle = ?`
    params.push(options.authorHandle)
  }

  const result = db.exec(sql, params)
  return parseWinrateRow(result)
}

/**
 * 曜日別（0=Sunday ... 6=Saturday、JST基準）勝率
 */
export async function getDayOfWeekWinrate(
  dayOfWeek: number,
  options: { lookbackDays?: number; authorHandle?: string } = {},
): Promise<WinrateRow> {
  const lookbackDays = options.lookbackDays ?? 90
  const db = await getDb()

  let sql = `
    SELECT COUNT(*) AS total,
           SUM(CASE WHEN o.hit_tp IS NOT NULL OR o.hit_sl IS NOT NULL THEN 1 ELSE 0 END) AS evaluated,
           SUM(CASE WHEN o.hit_tp = 1 THEN 1 ELSE 0 END) AS tp_hits
    FROM signals s
    JOIN tweets t ON s.tweet_id = t.id
    LEFT JOIN outcomes o ON o.signal_id = s.id
    WHERE CAST(strftime('%w', datetime(s.extracted_at, '+9 hours')) AS INTEGER) = ?
      AND s.extracted_at > datetime('now', ?)`

  const params: Array<string | number> = [dayOfWeek, `-${lookbackDays} days`]

  if (options.authorHandle) {
    sql += ` AND t.author_handle = ?`
    params.push(options.authorHandle)
  }

  const result = db.exec(sql, params)
  return parseWinrateRow(result)
}

/**
 * direction別（LONG/SHORT）勝率
 */
export async function getDirectionWinrate(
  direction: Direction,
  options: { lookbackDays?: number; authorHandle?: string } = {},
): Promise<WinrateRow> {
  const lookbackDays = options.lookbackDays ?? 60
  const db = await getDb()

  let sql = `
    SELECT COUNT(*) AS total,
           SUM(CASE WHEN o.hit_tp IS NOT NULL OR o.hit_sl IS NOT NULL THEN 1 ELSE 0 END) AS evaluated,
           SUM(CASE WHEN o.hit_tp = 1 THEN 1 ELSE 0 END) AS tp_hits
    FROM signals s
    JOIN tweets t ON s.tweet_id = t.id
    LEFT JOIN outcomes o ON o.signal_id = s.id
    WHERE s.direction = ?
      AND s.extracted_at > datetime('now', ?)`

  const params: Array<string | number> = [direction, `-${lookbackDays} days`]

  if (options.authorHandle) {
    sql += ` AND t.author_handle = ?`
    params.push(options.authorHandle)
  }

  const result = db.exec(sql, params)
  return parseWinrateRow(result)
}

/**
 * pattern_stats キャッシュから読み込み（日次サマリ済の場合）
 */
export async function getCachedWinrate(
  bucketType: string,
  bucketKey: string,
): Promise<WinrateRow | null> {
  const db = await getDb()
  const result = db.exec(
    `SELECT sample_size, evaluated_count, tp_hits, win_rate
     FROM pattern_stats
     WHERE bucket_type = ? AND bucket_key = ?
       AND computed_at > datetime('now', '-2 days')`,
    [bucketType, bucketKey],
  )

  if (result.length === 0 || !result[0]?.values?.length) return null
  const row = result[0].values[0]!
  return {
    sampleSize: Number(row[0] ?? 0),
    evaluatedCount: Number(row[1] ?? 0),
    tpHits: Number(row[2] ?? 0),
    winRate: row[3] === null ? null : Number(row[3]),
  }
}

/**
 * 全体サマリ（CLI 表示用）
 */
export interface AuthorSummary {
  authorHandle: string
  total: number
  evaluated: number
  tpHits: number
  winRate: number | null
}

export async function listAuthorSummaries(
  options: { lookbackDays?: number } = {},
): Promise<AuthorSummary[]> {
  const lookbackDays = options.lookbackDays ?? 90
  const db = await getDb()

  const result = db.exec(
    `SELECT t.author_handle,
            COUNT(*) AS total,
            SUM(CASE WHEN o.hit_tp IS NOT NULL OR o.hit_sl IS NOT NULL THEN 1 ELSE 0 END) AS evaluated,
            SUM(CASE WHEN o.hit_tp = 1 THEN 1 ELSE 0 END) AS tp_hits
     FROM signals s
     JOIN tweets t ON s.tweet_id = t.id
     LEFT JOIN outcomes o ON o.signal_id = s.id
     WHERE s.extracted_at > datetime('now', ?)
     GROUP BY t.author_handle
     ORDER BY total DESC`,
    [`-${lookbackDays} days`],
  )

  if (result.length === 0) return []
  const rows = result[0]?.values ?? []

  return rows.map((row) => {
    const total = Number(row[1] ?? 0)
    const evaluated = Number(row[2] ?? 0)
    const tpHits = Number(row[3] ?? 0)
    return {
      authorHandle: String(row[0]),
      total,
      evaluated,
      tpHits,
      winRate: evaluated >= MIN_SAMPLE_SIZE ? tpHits / evaluated : null,
    }
  })
}

/**
 * 期待値 = 勝率 × RR比率 - 負け率
 * rrRatio: TP pips / SL pips (例: 2.0 なら 2RR)
 */
export function calcExpectancy(winRate: number, rrRatio: number): number {
  return winRate * rrRatio - (1 - winRate)
}

function parseWinrateRow(result: QueryExecResult[]): WinrateRow {
  if (result.length === 0 || !result[0]?.values?.length) {
    return { sampleSize: 0, evaluatedCount: 0, tpHits: 0, winRate: null }
  }
  const row = result[0].values[0]!
  const sampleSize = Number(row[0] ?? 0)
  const evaluatedCount = Number(row[1] ?? 0)
  const tpHits = Number(row[2] ?? 0)

  return {
    sampleSize,
    evaluatedCount,
    tpHits,
    winRate: evaluatedCount >= MIN_SAMPLE_SIZE ? tpHits / evaluatedCount : null,
  }
}
