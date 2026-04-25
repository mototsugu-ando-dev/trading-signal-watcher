import cron from 'node-cron'
import { runOnce } from './scheduler/runner.js'
import { migrate } from './db/schema.js'
import { config } from './config.js'
import { log } from './logger.js'

async function main(): Promise<void> {
  log.info(`trading-signal-watcher 起動 (channel=${config.notify.channel})`)

  await migrate()

  // 起動直後に1回実行（取りこぼし回収）
  log.info('起動時バッチ実行（取りこぼし回収）')
  try {
    await runOnce()
  } catch (err) {
    log.error('起動時バッチでエラー', err)
  }

  // cron 起動
  log.info(`cronスケジュール: ${config.scrape.cron}`)
  cron.schedule(
    config.scrape.cron,
    async () => {
      try {
        await runOnce()
      } catch (err) {
        log.error('バッチ実行エラー', err)
      }
    },
    { timezone: 'Asia/Tokyo' },
  )

  // プロセス終了ハンドラ
  process.on('SIGINT', () => {
    log.info('SIGINT受信、終了します')
    process.exit(0)
  })
  process.on('SIGTERM', () => {
    log.info('SIGTERM受信、終了します')
    process.exit(0)
  })
}

main().catch((err) => {
  log.error('起動失敗', err)
  process.exit(1)
})
