import cron from 'node-cron'
import { runOnce } from './scheduler/runner.js'
import { runBackup } from './backup/runner.js'
import { runDailySummary } from './scheduler/daily-summary.js'
import { migrate } from './db/schema.js'
import { startApiServer } from './api/server.js'
import { closeDb } from './db/connection.js'
import { config } from './config.js'
import { log } from './logger.js'

async function main(): Promise<void> {
  log.info(`trading-signal-watcher 起動 (channel=${config.notify.channel})`)

  await migrate()

  // MT5連携用 HTTP API サーバ起動
  startApiServer()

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

  // 日次サマリcron（毎日 04:00 JST）
  log.info(`日次サマリcron: 0 4 * * * (JST)`)
  cron.schedule(
    '0 4 * * *',
    async () => {
      try {
        await runDailySummary()
      } catch (err) {
        log.error('日次サマリエラー', err)
      }
    },
    { timezone: 'Asia/Tokyo' },
  )

  // バックアップcron
  if (config.backup.enabled) {
    log.info(`バックアップcron: ${config.backup.cron}`)
    cron.schedule(
      config.backup.cron,
      async () => {
        try {
          await runBackup()
        } catch (err) {
          log.error('バックアップcronエラー', err)
        }
      },
      { timezone: 'Asia/Tokyo' },
    )
  } else {
    log.info('バックアップcron: 無効（BACKUP_ENABLED=false）')
  }

  // プロセス終了ハンドラ — DBを必ずディスクにフラッシュしてから終了
  let shuttingDown = false
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return
    shuttingDown = true
    log.info(`${signal}受信、終了処理開始`)
    try {
      await closeDb()
      log.info('DB保存完了、プロセス終了')
    } catch (err) {
      log.error('終了処理でエラー', err)
    }
    process.exit(0)
  }
  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}

main().catch((err) => {
  log.error('起動失敗', err)
  process.exit(1)
})
