import { getDb, saveDb } from '../connection.js'

export type Decision = 'NOTIFY' | 'SKIP' | 'MANUAL_REVIEW'

export interface EvaluationRow {
  id?: number
  signalId: number
  traderWinrate?: number
  similarPatternCount?: number
  similarPatternWinrate?: number
  marketContextJson?: string
  finalConfidence: number
  decision: Decision
  reasoning?: string
  evaluatedAt?: string
}

export async function insertEvaluation(ev: EvaluationRow): Promise<number> {
  const db = await getDb()

  db.run(
    `INSERT INTO evaluations
      (signal_id, trader_winrate, similar_pattern_count, similar_pattern_winrate,
       market_context_json, final_confidence, decision, reasoning)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      ev.signalId,
      ev.traderWinrate ?? null,
      ev.similarPatternCount ?? null,
      ev.similarPatternWinrate ?? null,
      ev.marketContextJson ?? null,
      ev.finalConfidence,
      ev.decision,
      ev.reasoning ?? null,
    ],
  )

  const result = db.exec(`SELECT last_insert_rowid()`)
  const newId = Number(result[0]?.values[0]?.[0])

  await saveDb()
  return newId
}
