import { getDb, closeDb } from '../src/db/connection.js'
import { migrate } from '../src/db/schema.js'

async function main(): Promise<void> {
  await migrate()
  const db = await getDb()

  const sigs = db.exec('SELECT id, status, mt5_ticket, executed_price, tweet_id FROM signals ORDER BY id DESC LIMIT 10')
  console.log('signals:', JSON.stringify(sigs[0]?.values ?? []))

  const evals = db.exec('SELECT id, signal_id, decision FROM evaluations ORDER BY id DESC LIMIT 10')
  console.log('evaluations:', JSON.stringify(evals[0]?.values ?? []))

  await closeDb()
}
main().catch(console.error)
