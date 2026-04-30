import type { ParsedFields } from './classifier.js'
import { findExecutedSignalsBySymbol, markSignalClosed } from '../db/repositories/signals.js'
import { recordOutcome } from '../db/repositories/outcomes.js'
import { log } from '../logger.js'

export interface OpenChatResultProcessResult {
  signalId: number
}

/**
 * OpenChat の RESULT メッセージを処理し、対応する EXECUTED シグナルに outcome を記録する。
 *
 * マッチ戦略: 同一 symbol（direction があれば一致優先）の EXECUTED シグナルのうち
 * 最も新しいものを対象とする。
 */
export async function processOpenChatResult(
  parsed: ParsedFields,
  meta: { sourceMessageId: string; senderName?: string },
): Promise<OpenChatResultProcessResult | null> {
  if (!parsed.symbol) {
    log.info('RESULT: symbol なし — マッチスキップ')
    return null
  }

  // direction 一致優先で検索、なければ symbol のみで再検索
  let candidates = await findExecutedSignalsBySymbol(parsed.symbol, parsed.direction, 5)
  if (candidates.length === 0 && parsed.direction) {
    candidates = await findExecutedSignalsBySymbol(parsed.symbol, undefined, 5)
  }

  if (candidates.length === 0) {
    log.info(`RESULT: EXECUTED シグナルなし (symbol=${parsed.symbol}) — スキップ`)
    return null
  }

  // 最新の EXECUTED シグナルを採用
  const signal = candidates[0]!

  await recordOutcome({
    signalId: signal.id!,
    hitTp: parsed.resultHitTp ?? null,
    hitSl: parsed.resultHitSl ?? null,
    closedAt: new Date().toISOString(),
    pnlPips: parsed.resultPnlPips,
    notes: `OpenChat自動記録 sender=${meta.senderName ?? '-'} msgId=${meta.sourceMessageId}`,
  })

  await markSignalClosed(signal.id!)

  log.info(
    `RESULT自動記録: signal ${signal.id} CLOSED ` +
    `(hitTp=${parsed.resultHitTp ?? '-'} hitSl=${parsed.resultHitSl ?? '-'} pnl=${parsed.resultPnlPips ?? '-'}pips)`,
  )

  return { signalId: signal.id! }
}
