import { getDb, saveDb } from '../connection.js'

export type Direction = 'LONG' | 'SHORT'

export interface SignalRow {
  id?: number
  tweetId: string
  symbol: string
  direction: Direction
  entryPrice?: number
  tp?: number
  sl?: number
  rawMatch?: string
  extractedAt?: string
}

export async function insertSignal(signal: SignalRow): Promise<{ isNew: boolean; id?: number }> {
  const db = await getDb()

  const exists = db.exec(
    `SELECT id FROM signals WHERE tweet_id = ?`,
    [signal.tweetId],
  )

  if (exists.length > 0 && exists[0]?.values.length) {
    return { isNew: false, id: Number(exists[0].values[0]?.[0]) }
  }

  db.run(
    `INSERT INTO signals
      (tweet_id, symbol, direction, entry_price, tp, sl, raw_match)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      signal.tweetId,
      signal.symbol,
      signal.direction,
      signal.entryPrice ?? null,
      signal.tp ?? null,
      signal.sl ?? null,
      signal.rawMatch ?? null,
    ],
  )

  const result = db.exec(`SELECT last_insert_rowid()`)
  const newId = Number(result[0]?.values[0]?.[0])

  await saveDb()
  return { isNew: true, id: newId }
}

export async function listSignals(limit = 20): Promise<SignalRow[]> {
  const db = await getDb()
  const result = db.exec(
    `SELECT id, tweet_id, symbol, direction, entry_price, tp, sl, raw_match, extracted_at
     FROM signals ORDER BY id DESC LIMIT ?`,
    [limit],
  )

  if (result.length === 0) return []
  const rows = result[0]?.values ?? []

  return rows.map((row) => ({
    id: Number(row[0]),
    tweetId: String(row[1]),
    symbol: String(row[2]),
    direction: String(row[3]) as Direction,
    entryPrice: row[4] !== null ? Number(row[4]) : undefined,
    tp: row[5] !== null ? Number(row[5]) : undefined,
    sl: row[6] !== null ? Number(row[6]) : undefined,
    rawMatch: row[7] ? String(row[7]) : undefined,
    extractedAt: row[8] ? String(row[8]) : undefined,
  }))
}

export async function findSignalById(id: number): Promise<SignalRow | null> {
  const db = await getDb()
  const result = db.exec(
    `SELECT id, tweet_id, symbol, direction, entry_price, tp, sl, raw_match, extracted_at
     FROM signals WHERE id = ?`,
    [id],
  )

  if (result.length === 0 || !result[0]?.values.length) return null
  const row = result[0].values[0]!

  return {
    id: Number(row[0]),
    tweetId: String(row[1]),
    symbol: String(row[2]),
    direction: String(row[3]) as Direction,
    entryPrice: row[4] !== null ? Number(row[4]) : undefined,
    tp: row[5] !== null ? Number(row[5]) : undefined,
    sl: row[6] !== null ? Number(row[6]) : undefined,
    rawMatch: row[7] ? String(row[7]) : undefined,
    extractedAt: row[8] ? String(row[8]) : undefined,
  }
}
