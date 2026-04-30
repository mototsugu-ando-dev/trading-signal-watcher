import type { SignalRow } from '../db/repositories/signals.js'
import type { ConfidenceResult } from '../scoring/confidence.js'
import type { SimilarSignalSummary } from '../rag/search.js'

export interface NotifyContext {
  signal: SignalRow
  confidence: ConfidenceResult
  similar: SimilarSignalSummary
  /** ソース表示文字列。X ツイートURL または "OpenChat (LINE) / 配信者名" など */
  source: string
  needsManualReview: boolean
  /** 配信者名（根拠表示用）。省略時は source から推定 */
  authorHandle?: string
}

export function formatEntryNotification(ctx: NotifyContext): string {
  const { signal, confidence, similar, source, needsManualReview } = ctx
  const authorHandle = ctx.authorHandle ?? source

  const directionLabel = signal.direction === 'LONG' ? 'ロング（買い）' : 'ショート（売り）'
  const confidencePercent = Math.round(confidence.finalConfidence * 100)
  const confidenceTier = confidenceTierLabel(confidence.finalConfidence)

  const lines: string[] = []
  lines.push('【エントリーシグナル検出】')
  lines.push(`通貨ペア： ${signal.symbol}`)
  lines.push(`タイプ： ${directionLabel}`)
  if (signal.entryPrice !== undefined) lines.push(`価格： ${formatPrice(signal.entryPrice)}`)
  if (signal.tp !== undefined) lines.push(`TP： ${formatPrice(signal.tp)}`)
  if (signal.sl !== undefined) lines.push(`SL： ${formatPrice(signal.sl)}`)
  lines.push('')
  lines.push(`信頼度： ${confidencePercent}%（${confidenceTier}）`)

  if (confidence.traderWinrate !== null || similar.evaluatedCount > 0) {
    lines.push('根拠：')
    if (confidence.traderWinrate !== null) {
      lines.push(`- ${authorHandle} 過去勝率 ${Math.round(confidence.traderWinrate * 100)}%`)
    }
    if (similar.evaluatedCount > 0 && similar.winRate !== null) {
      lines.push(
        `- 類似パターン ${similar.evaluatedCount}件中 ${Math.round(similar.winRate * similar.evaluatedCount)}勝（${Math.round(similar.winRate * 100)}%）`,
      )
    }
  } else {
    lines.push('根拠： データ蓄積中（初期段階のため信頼度はニュートラル値）')
  }

  lines.push('')
  lines.push(`ソース： ${source}`)
  if (needsManualReview) {
    lines.push('要手動確認： あり')
  }

  return lines.join('\n')
}

function confidenceTierLabel(c: number): string {
  if (c >= 0.8) return '高'
  if (c >= 0.7) return '中〜高'
  if (c >= 0.4) return '中'
  return '低'
}

function formatPrice(n: number): string {
  if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
  return String(n)
}
