import { migrate } from '../src/db/schema.js'
import { runScrape } from '../src/x/monitor.js'
import { upsertAccount } from '../src/db/repositories/fetch-state.js'
import { closeDb } from '../src/db/connection.js'
import { log } from '../src/logger.js'

async function main(): Promise<void> {
  await migrate()

  // 確定済みの2アカウントを seed
  await upsertAccount('@syo_fxbtc', true)
  await upsertAccount('@MUROxFX', true)

  log.info('X 取得テスト開始')
  const result = await runScrape()
  log.info('結果', result)

  await closeDb()
}

main().catch((err) => {
  console.error('test-x-fetch failed', err)
  process.exit(1)
})
