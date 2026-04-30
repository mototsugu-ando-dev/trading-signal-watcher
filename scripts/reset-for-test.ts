import { getDb, saveDb, closeDb } from '../src/db/connection.js'
import { migrate } from '../src/db/schema.js'
import { log } from '../src/logger.js'

async function main(): Promise<void> {
  await migrate()
  const db = await getDb()

  db.run('DELETE FROM notifications')
  db.run('DELETE FROM evaluations')
  db.run('DELETE FROM signals')
  db.run('DELETE FROM tweets')
  db.run('UPDATE fetch_state SET last_tweet_id = NULL')

  const rows = db.exec('SELECT account, last_tweet_id FROM fetch_state')
  log.info('fetch_state after reset: ' + JSON.stringify(rows[0]?.values ?? []))

  await saveDb()
  await closeDb()
  log.success('テスト用DBリセット完了')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
