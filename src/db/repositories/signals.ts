import { getDb, saveDb } from '../connection.js'

export type Direction = 'LONG' | 'SHORT'
export type SignalStatus = 'PENDING' | 'EXECUTED' | 'CLOSED' | 'FAILED' | 'SKIPPED' | 'REVIEW'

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
  status?: SignalStatus
  mt5Ticket?: number
  executedPrice?: number
  executedAt?: string
}

export interface PendingSignal {
  id: number
  symbol: string
  direction: Direction
  entryPrice: number | null
  tp: number | null
  sl: number | null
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

export async function findPendingSignalsForExecution(limit = 10): Promise<PendingSignal[]> {
  const db = await getDb()
  const result = db.exec(
    `SELECT s.id, s.symbol, s.direction, s.entry_price, s.tp, s.sl
     FROM signals s
     INNER JOIN evaluations e ON e.signal_id = s.id
     WHERE s.status = 'PENDING'
       AND e.decision = 'NOTIFY'
     ORDER BY s.id ASC
     LIMIT ?`,
    [limit],
  )

  if (result.length === 0) return []
  const rows = result[0]?.values ?? []

  return rows.map((row) => ({
    id: Number(row[0]),
    symbol: String(row[1]),
    direction: String(row[2]) as Direction,
    entryPrice: row[3] !== null ? Number(row[3]) : null,
    tp: row[4] !== null ? Number(row[4]) : null,
    sl: row[5] !== null ? Number(row[5]) : null,
  }))
}

export async function markSignalExecuted(
  id: number,
  ticket: number,
  executedPrice: number,
): Promise<void> {
  const db = await getDb()
  db.run(
    `UPDATE signals
     SET status = 'EXECUTED',
         status_updated_at = datetime('now'),
         mt5_ticket = ?,
         executed_price = ?,
         executed_at = datetime('now')
     WHERE id = ?`,
    [ticket, executedPrice, id],
  )
  await saveDb()
}

export async function markSignalFailed(id: number): Promise<void> {
  const db = await getDb()
  db.run(
    `UPDATE signals
     SET status = 'FAILED',
         status_updated_at = datetime('now')
     WHERE id = ?`,
    [id],
  )
  await saveDb()
}

export async function updateSignalStatus(id: number, status: SignalStatus): Promise<void> {
  const db = await getDb()
  db.run(
    `UPDATE signals
     SET status = ?,
         status_updated_at = datetime('now')
     WHERE id = ?`,
    [status, id],
  )
  await saveDb()
}

export async function markSignalClosed(id: number): Promise<void> {
  const db = await getDb()
  db.run(
    `UPDATE signals
     SET status = 'CLOSED',
         status_updated_at = datetime('now')
     WHERE id = ?`,
    [id],
  )
  await saveDb()
}

export async function findExecutedSignalsBySymbol(
  symbol: string,
  direction?: Direction,
  limit = 5,
): Promise<SignalRow[]> {
  const db = await getDb()
  const sql = direction
    ? `SELECT id, tweet_id, symbol, direction, entry_price, tp, sl, raw_match, extracted_at
       FROM signals
       WHERE status = 'EXECUTED' AND symbol = ? AND direction = ?
       ORDER BY executed_at DESC LIMIT ?`
    : `SELECT id, tweet_id, symbol, direction, entry_price, tp, sl, raw_match, extracted_at
       FROM signals
       WHERE status = 'EXECUTED' AND symbol = ?
       ORDER BY executed_at DESC LIMIT ?`

  const params = direction ? [symbol, direction, limit] : [symbol, limit]
  const result = db.exec(sql, params)

  if (result.length === 0) return []
  return (result[0]?.values ?? []).map((row) => ({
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
