import type { Direction } from '../db/repositories/signals.js'

export interface ExtractedSignal {
  symbol: string
  direction: Direction
  entryPrice?: number
  tp?: number
  sl?: number
  rawMatch: string
}

// MT5 の InpSymbolFilter と合わせてスラッシュなし形式を使用する
const SYMBOL_PATTERNS: Array<{ pattern: RegExp; canonical: string }> = [
  { pattern: /XAU\s*[\/／]?\s*USD/i, canonical: 'XAUUSD' },
  { pattern: /GOLD|ゴールド/i, canonical: 'XAUUSD' },
  { pattern: /USD\s*[\/／]?\s*JPY/i, canonical: 'USDJPY' },
  { pattern: /EUR\s*[\/／]?\s*USD/i, canonical: 'EURUSD' },
  { pattern: /GBP\s*[\/／]?\s*USD/i, canonical: 'GBPUSD' },
  { pattern: /BTC\s*[\/／]?\s*USDT?/i, canonical: 'BTCUSDT' },
  { pattern: /ETH\s*[\/／]?\s*USDT?/i, canonical: 'ETHUSDT' },
]

const LONG_KEYWORDS = ['ロング', 'LONG', '買い', 'BUY', 'long', 'buy']
const SHORT_KEYWORDS = ['ショート', 'SHORT', '売り', 'SELL', 'short', 'sell']

const ORDINAL_MARK = '[①②③④⑤⑥⑦⑧⑨⑩]?'

const PRICE_NEAR_KEYWORD = /(?:価格|エントリー|entry|@|＠)\s*[:：]?\s*([0-9,]{1,8}(?:\.\d{1,4})?)/i
const PRICE_RANGE = /(?:^|\n)\s*([0-9,]{2,8}(?:\.\d{1,4})?)\s*[~〜～-]\s*[0-9,]{2,8}(?:\.\d{1,4})?/m
const TP_PATTERN = new RegExp(`(?:TP|tp|利確|T\\.P\\.?)${ORDINAL_MARK}\\s*[:：]?\\s*([0-9,]{1,8}(?:\\.\\d{1,4})?)`, 'i')
const SL_PATTERN = new RegExp(`(?:SL|sl|損切り?|S\\.L\\.?|ストップ)${ORDINAL_MARK}\\s*[:：]?\\s*([0-9,]{1,8}(?:\\.\\d{1,4})?)`, 'i')

function detectSymbol(text: string): string | null {
  for (const { pattern, canonical } of SYMBOL_PATTERNS) {
    if (pattern.test(text)) return canonical
  }
  return null
}

function detectDirection(text: string): Direction | null {
  const hasLong = LONG_KEYWORDS.some((kw) => new RegExp(`(^|\\W)${escapeRegex(kw)}(\\W|$)`, 'i').test(text))
  const hasShort = SHORT_KEYWORDS.some((kw) => new RegExp(`(^|\\W)${escapeRegex(kw)}(\\W|$)`, 'i').test(text))

  if (hasLong && !hasShort) return 'LONG'
  if (hasShort && !hasLong) return 'SHORT'
  return null
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function parseNumber(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  const cleaned = raw.replace(/,/g, '')
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : undefined
}

export function extractSignal(text: string): ExtractedSignal | null {
  const symbol = detectSymbol(text)
  if (!symbol) return null

  const direction = detectDirection(text)
  if (!direction) return null

  const tpMatch = text.match(TP_PATTERN)
  const slMatch = text.match(SL_PATTERN)
  const priceMatch = text.match(PRICE_NEAR_KEYWORD)
  const rangeMatch = priceMatch ? null : text.match(PRICE_RANGE)
  const entryPrice = parseNumber(priceMatch?.[1]) ?? parseNumber(rangeMatch?.[1])

  return {
    symbol,
    direction,
    entryPrice,
    tp: parseNumber(tpMatch?.[1]),
    sl: parseNumber(slMatch?.[1]),
    rawMatch: JSON.stringify({
      symbol,
      direction,
      tpMatch: tpMatch?.[0] ?? null,
      slMatch: slMatch?.[0] ?? null,
      priceMatch: priceMatch?.[0] ?? null,
      rangeMatch: rangeMatch?.[0] ?? null,
    }),
  }
}
