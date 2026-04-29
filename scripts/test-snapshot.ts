import { captureTradingViewSnapshot } from '../src/tradingview/snapshot.js'
import { log } from '../src/logger.js'

async function main(): Promise<void> {
  log.info('TradingViewスナップショットテスト開始')
  const result = await captureTradingViewSnapshot('XAU/USD', 999)
  if (result) {
    log.success(`成功: ${result.filePath}`)
    log.info(`  TVシンボル: ${result.tvSymbol}`)
    log.info(`  URL: ${result.url}`)
  } else {
    log.error('失敗')
    process.exit(1)
  }
}

main().catch((err) => {
  console.error('test-snapshot failed', err)
  process.exit(1)
})
