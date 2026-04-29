import path from 'node:path'
import fs from 'node:fs/promises'
import { log } from '../logger.js'

const SYMBOL_TO_TV: Record<string, string> = {
  'XAU/USD': 'OANDA:XAUUSD',
  'USD/JPY': 'OANDA:USDJPY',
  'EUR/USD': 'OANDA:EURUSD',
  'GBP/USD': 'OANDA:GBPUSD',
  'BTC/USDT': 'BINANCE:BTCUSDT',
  'ETH/USDT': 'BINANCE:ETHUSDT',
}

export interface SnapshotResult {
  filePath: string
  symbol: string
  tvSymbol: string
  url: string
}

export async function captureTradingViewSnapshot(
  symbol: string,
  signalId: number,
): Promise<SnapshotResult | null> {
  const tvSymbol = SYMBOL_TO_TV[symbol]
  if (!tvSymbol) {
    log.warn(`TradingViewシンボルマッピングなし: ${symbol}`)
    return null
  }

  let chromium: typeof import('playwright').chromium
  try {
    const playwright = await import('playwright')
    chromium = playwright.chromium
  } catch (err) {
    log.warn('Playwrightが未インストール。スナップショットをスキップ', err)
    return null
  }

  const url = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tvSymbol)}`
  const outDir = path.resolve(process.cwd(), 'data/snapshots')
  await fs.mkdir(outDir, { recursive: true })

  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  const outPath = path.join(outDir, `signal-${signalId}-${ts}.png`)

  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  try {
    browser = await chromium.launch({ headless: true })
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      locale: 'en-US',
    })
    const page = await context.newPage()
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})
    await page.waitForTimeout(3000)
    await page.screenshot({ path: outPath, fullPage: false })
    log.info(`スナップショット保存: ${outPath}`)
    return { filePath: outPath, symbol, tvSymbol, url }
  } catch (err) {
    log.error('TradingViewスナップショット失敗', err)
    return null
  } finally {
    await browser?.close().catch(() => {})
  }
}
