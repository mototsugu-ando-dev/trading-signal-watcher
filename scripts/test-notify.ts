import { migrate } from '../src/db/schema.js'
import { config } from '../src/config.js'
import { sendTelegramMessage } from '../src/notify/telegram.js'
import { sendLineMessage } from '../src/notify/line.js'
import { closeDb } from '../src/db/connection.js'
import { log } from '../src/logger.js'

async function main(): Promise<void> {
  await migrate()

  const sample = `【エントリーシグナル検出】
通貨ペア： XAU/USD
タイプ： ロング（買い）
価格： 2,320.50 USD
TP： 2,340.00 USD
SL： 2,305.00 USD

信頼度： 50%（中）
根拠： テスト送信（実シグナルではありません）

ソース： https://x.com/test/status/123`

  log.info(`テスト送信先: ${config.notify.channel}`)

  if (config.notify.channel === 'TELEGRAM') {
    await sendTelegramMessage(sample)
  } else {
    await sendLineMessage(sample)
  }

  log.success('テスト送信完了')
  await closeDb()
}

main().catch((err) => {
  console.error('test-notify failed', err)
  process.exit(1)
})
