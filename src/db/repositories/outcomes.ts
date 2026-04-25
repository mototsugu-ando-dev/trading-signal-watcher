import { getDb, saveDb } from '../connection.js'

export interface OutcomeRow {
  signalId: number
  hitTp?: boolean | null
  hitSl?: boolean | null
  closedAt?: string
  pnlPips?: number
  notes?: string
}

export async function recordOutcome(outcome: OutcomeRow): Promise<void> {
  const db = await getDb()

  db.run(
    `INSERT INTO outcomes (signal_id, hit_tp, hit_sl, closed_at, pnl_pips, notes)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(signal_id) DO UPDATE SET
       hit_tp = excluded.hit_tp,
       hit_sl = excluded.hit_sl,
       closed_at = excluded.closed_at,
       pnl_pips = excluded.pnl_pips,
       notes = excluded.notes`,
    [
      outcome.signalId,
      outcome.hitTp === null || outcome.hitTp === undefined ? null : outcome.hitTp ? 1 : 0,
      outcome.hitSl === null || outcome.hitSl === undefined ? null : outcome.hitSl ? 1 : 0,
      outcome.closedAt ?? null,
      outcome.pnlPips ?? null,
      outcome.notes ?? null,
    ],
  )

  await saveDb()
}
