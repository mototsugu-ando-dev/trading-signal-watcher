import {
  insertSignal,
  findSignalById,
  updateSignalStatus,
} from '../db/repositories/signals.js'
import { insertEvaluation, type Decision } from '../db/repositories/evaluations.js'
import { calculateConfidence } from '../scoring/confidence.js'
import { findSimilarSignals } from '../rag/search.js'
import { formatEntryNotification } from '../notify/formatter.js'
import { notify } from '../notify/index.js'
import { config } from '../config.js'
import { log } from '../logger.js'
import type { ParsedFields } from './classifier.js'

export interface OpenChatProcessResult {
  signalId: number
  decision: Decision
}

/**
 * OpenChat の ENTRY メッセージを signal パイプラインに流す。
 * X ツイートの processTweet() に相当するが OpenChat 専用の調整を加える:
 *   - confidence 閾値を X より低め（NOTIFY: 0.4）に設定（初期データ不足を考慮）
 *   - tweetUrl の代わりに "OpenChat (LINE)" を表示
 */
export async function processOpenChatEntry(
  parsed: ParsedFields,
  meta: {
    sourceMessageId: string
    senderName?: string
    sourceChat?: string
  },
): Promise<OpenChatProcessResult | null> {
  if (!parsed.symbol || !parsed.direction) return null

  // signals テーブルの unique key として openchat- プレフィックスを使用
  const tweetId = `openchat-${meta.sourceMessageId}`
  const authorHandle = meta.senderName ?? 'openchat'

  const insertResult = await insertSignal({
    tweetId,
    symbol: parsed.symbol,
    direction: parsed.direction,
    entryPrice: parsed.entryPrice,
    tp: parsed.tp?.[0],
    sl: parsed.sl,
    rawMatch: JSON.stringify(parsed),
  })

  if (!insertResult.isNew) {
    log.debug(`OpenChat シグナル重複スキップ: ${tweetId}`)
    return null
  }

  const signal = await findSignalById(insertResult.id!)
  if (!signal) return null

  log.info(
    `OpenChat シグナル検出: ${signal.symbol} ${signal.direction}` +
    ` entry=${signal.entryPrice ?? '-'} tp=${signal.tp ?? '-'} sl=${signal.sl ?? '-'}` +
    ` (sender=${authorHandle})`,
  )

  // スコアリング（過去データ不足時は 0.5 ニュートラル）
  const confidence = await calculateConfidence(signal, { authorHandle })
  const similar = await findSimilarSignals(signal, { authorHandle })

  // OpenChat は信頼できるキュレーション源のため NOTIFY 閾値を 0.4 に引き下げ
  const OPENCHAT_NOTIFY_THRESHOLD = Math.min(config.thresholds.notify, 0.4)
  const decision = decideRouting(confidence.finalConfidence, OPENCHAT_NOTIFY_THRESHOLD, config.thresholds.review)

  const evalId = await insertEvaluation({
    signalId: signal.id!,
    traderWinrate: confidence.traderWinrate ?? undefined,
    similarPatternCount: similar.similarCount,
    similarPatternWinrate: similar.winRate ?? undefined,
    marketContextJson: JSON.stringify({
      source: 'openchat',
      senderName: authorHandle,
      features: confidence.features,
    }),
    finalConfidence: confidence.finalConfidence,
    decision,
    reasoning: `OpenChat経由 (sender=${authorHandle})`,
  })

  log.info(
    `  confidence=${confidence.finalConfidence.toFixed(3)} → ${decision} (openchat threshold=${OPENCHAT_NOTIFY_THRESHOLD})`,
  )

  if (decision === 'SKIP') {
    await updateSignalStatus(signal.id!, 'SKIPPED')
    return { signalId: signal.id!, decision }
  }

  if (decision === 'MANUAL_REVIEW') {
    await updateSignalStatus(signal.id!, 'REVIEW')
  }

  const text = formatEntryNotification({
    signal,
    confidence,
    similar,
    source: `OpenChat (${meta.sourceChat ?? 'LINE'}) / ${authorHandle}`,
    needsManualReview: decision === 'MANUAL_REVIEW',
  })

  await notify({ evaluationId: evalId, text })

  return { signalId: signal.id!, decision }
}

function decideRouting(confidence: number, notifyThreshold: number, reviewThreshold: number): Decision {
  if (confidence >= notifyThreshold) return 'NOTIFY'
  if (confidence >= reviewThreshold) return 'MANUAL_REVIEW'
  return 'SKIP'
}
