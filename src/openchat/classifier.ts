import type { OpenChatCategory } from '../db/repositories/open-chat.js'
import type { Direction } from '../db/repositories/signals.js'

export interface ClassifiedMessage {
  category: OpenChatCategory
  parsed: ParsedFields
}

export interface ParsedFields {
  symbol?: string
  direction?: Direction
  entryPrice?: number
  entryRange?: { from: number; to: number }
  tp?: number[]
  sl?: number
  resultPnlPips?: number
  resultHitTp?: boolean
  resultHitSl?: boolean
  notes?: string
}

const SYMBOL_KEYWORDS: Array<{ pattern: RegExp; symbol: string }> = [
  { pattern: /XAUUSD|ゴールド|GOLD/i, symbol: 'XAUUSD' },
  { pattern: /USDJPY|ドル円/i, symbol: 'USDJPY' },
  { pattern: /EURUSD|ユーロドル/i, symbol: 'EURUSD' },
  { pattern: /GBPUSD|ポンドドル/i, symbol: 'GBPUSD' },
  { pattern: /BTC(?:USDT?)?|ビットコイン/i, symbol: 'BTCUSDT' },
  { pattern: /ETH(?:USDT?)?|イーサ/i, symbol: 'ETHUSDT' },
]

const PRE_ENTRY_PATTERNS = [
  /Ready\s*[~〜～]+\s*(?:Buy|Sell|Long|Short|ロング|ショート)/i,
  /(?:エントリー|entry)\s*(?:準備|待機|間近)/i,
  /(?:準備|待機)\s*(?:してください|お願いします)/,
]

const ENTRY_TRIGGER_PATTERNS = [
  /GO\s*[!！]+\s*\d+/i,
  /^XAU(?:USD)?\s*(?:ロング|ショート|long|short)/im,
  /^(?:ゴールド|gold|XAU)\s*(?:ロング|ショート|long|short)/im,
  /(?:エントリー|entry)\s*[:：]\s*\d/,
]

const RESULT_PATTERNS = [
  /TP\s*\d+\s*(?:達成|hit|到達)/i,
  /SL\s*(?:hit|to|に|到達|引っかか)/i,
  /(?:利確|損切り|撤退)/,
  /[+\-]?\d+\s*(?:pips?|円|JPY|USD)\s*(?:獲得|利益|損失)/i,
  /^結果\s*[:：]/m,
]

/**
 * メッセージを分類して構造化フィールドを抽出する。
 * 既知の2フォーマット:
 *   1. 日本語 "XAUUSD ショート！！" + "エントリー：4792" + "SL：4798" + "TP①：4789..."
 *   2. 英語混在 "Ready~~~Buy" → "GO!!!4673" → "ゴールドロング 4673~4668 SL4673 TP4678..."
 */
export function classifyOpenChatMessage(rawText: string): ClassifiedMessage {
  const text = rawText.trim()
  const parsed: ParsedFields = {}

  // symbol
  for (const { pattern, symbol } of SYMBOL_KEYWORDS) {
    if (pattern.test(text)) {
      parsed.symbol = symbol
      break
    }
  }

  // direction
  if (/(?:ショート|short|sell|売り)/i.test(text)) {
    parsed.direction = 'SHORT'
  } else if (/(?:ロング|long|buy|買い)/i.test(text)) {
    parsed.direction = 'LONG'
  }

  // entryPrice / entryRange
  const entryMatch = text.match(/(?:エントリー|entry)\s*[:：]?\s*([\d.]+)(?:\s*[~〜～\-–]\s*([\d.]+))?/i)
  if (entryMatch) {
    parsed.entryPrice = Number(entryMatch[1])
    if (entryMatch[2]) {
      parsed.entryRange = { from: Number(entryMatch[1]), to: Number(entryMatch[2]) }
    }
  } else {
    // "ゴールドロング 4673~4668" のような価格レンジ単独表記
    const rangeMatch = text.match(/([\d.]+)\s*[~〜～\-–]\s*([\d.]+)/)
    if (rangeMatch) {
      parsed.entryRange = { from: Number(rangeMatch[1]), to: Number(rangeMatch[2]) }
      parsed.entryPrice = (Number(rangeMatch[1]) + Number(rangeMatch[2])) / 2
    }
    // "GO!!!4673" のような単独
    const goMatch = text.match(/GO\s*[!！]+\s*([\d.]+)/i)
    if (goMatch && parsed.entryPrice === undefined) {
      parsed.entryPrice = Number(goMatch[1])
    }
  }

  // SL
  const slMatch = text.match(/SL\s*[:：]?\s*([\d.]+)/i)
  if (slMatch) {
    parsed.sl = Number(slMatch[1])
  }

  // TP（複数対応）— 2パターンを別々に走査して結合
  const tpValues: number[] = []
  // パターン1: "TP①：4789", "TP1: 4789", "TP：4789"（コロン必須）
  const tpRegex1 = /TP[①②③]?\d?\s*[:：]\s*([\d.]+)/gi
  let m: RegExpExecArray | null
  while ((m = tpRegex1.exec(text)) !== null) {
    const v = Number(m[1])
    if (!Number.isNaN(v)) tpValues.push(v)
  }
  // パターン2: "TP4789"（コロン無し・直接数字 3桁以上）— 値マーカーTP1等を誤検知しないよう3桁要求
  const tpRegex2 = /TP(\d{3,}(?:\.\d+)?)/gi
  while ((m = tpRegex2.exec(text)) !== null) {
    const v = Number(m[1])
    if (!Number.isNaN(v) && !tpValues.includes(v)) tpValues.push(v)
  }
  if (tpValues.length > 0) parsed.tp = tpValues

  // 結果
  const pnlMatch = text.match(/([+\-]?\d+(?:\.\d+)?)\s*(?:pips?)/i)
  if (pnlMatch) {
    parsed.resultPnlPips = Number(pnlMatch[1])
  }
  if (/TP\s*\d*\s*(?:達成|hit|到達)/i.test(text)) parsed.resultHitTp = true
  if (/SL\s*(?:hit|to|に|引っかか|到達)/i.test(text)) parsed.resultHitSl = true

  // カテゴリ判定（優先度: RESULT > PRE_ENTRY > ENTRY > OTHER）
  const category = determineCategory(text, parsed)

  return { category, parsed }
}

function determineCategory(text: string, parsed: ParsedFields): OpenChatCategory {
  const isResult = RESULT_PATTERNS.some((p) => p.test(text))
    || parsed.resultHitTp === true
    || parsed.resultHitSl === true
    || parsed.resultPnlPips !== undefined
  if (isResult) return 'RESULT'

  const isPreEntry = PRE_ENTRY_PATTERNS.some((p) => p.test(text))
  if (isPreEntry) return 'PRE_ENTRY'

  const hasEntryTrigger = ENTRY_TRIGGER_PATTERNS.some((p) => p.test(text))
  const hasEntryFields = parsed.entryPrice !== undefined || parsed.entryRange !== undefined
  const hasSlTp = parsed.sl !== undefined && parsed.tp && parsed.tp.length > 0
  const hasMultipleTp = (parsed.tp?.length ?? 0) >= 2

  // ENTRY 判定:
  //  - 明示的なENTRYトリガ語あり、または
  //  - symbol+direction揃ってentryFieldsがある、または
  //  - SL+TPが両方ある（継続メッセージ想定）、または
  //  - TPが複数（継続メッセージ想定）
  if (hasEntryTrigger) return 'ENTRY'
  if (hasEntryFields && parsed.symbol && parsed.direction) return 'ENTRY'
  if (hasSlTp || hasMultipleTp) return 'ENTRY'

  return 'OTHER'
}
