import { runScrape } from '../x/monitor.js'
import { extractSignal } from '../signals/extractor.js'
import { insertSignal, findSignalById, updateSignalStatus } from '../db/repositories/signals.js'
import { calculateConfidence } from '../scoring/confidence.js'
import { findSimilarSignals } from '../rag/search.js'
import { insertEvaluation, type Decision } from '../db/repositories/evaluations.js'
import { evaluateWithClaude } from '../ai/claude.js'
import { formatEntryNotification } from '../notify/formatter.js'
import { notify } from '../notify/index.js'
import { captureTradingViewSnapshot } from '../tradingview/snapshot.js'
import { config } from '../config.js'
import { log } from '../logger.js'

export async function runOnce(): Promise<void> {
  log.info('=== バッチ開始 ===')

  // ① X差分取得 + 生データ蓄積
  const scrape = await runScrape()
  if (scrape.newTweets === 0) {
    log.info('新規ツイートなし')
    log.info('=== バッチ終了 ===')
    return
  }

  // 取得した新規ツイートのみ処理（since_idで重複は弾けているため信頼）
  for (const tweet of scrape.tweets) {
    await processTweet({
      id: tweet.tweetId,
      authorHandle: tweet.authorHandle,
      text: tweet.text,
      postedAt: tweet.postedAt,
    })
  }

  log.info('=== バッチ終了 ===')
}

interface ProcessableTweet {
  id: string
  authorHandle: string
  text: string
  postedAt: string
}

async function processTweet(tweet: ProcessableTweet): Promise<void> {
  // ② ルールベース抽出
  const extracted = extractSignal(tweet.text)
  if (!extracted) return

  const insertResult = await insertSignal({
    tweetId: tweet.id,
    symbol: extracted.symbol,
    direction: extracted.direction,
    entryPrice: extracted.entryPrice,
    tp: extracted.tp,
    sl: extracted.sl,
    rawMatch: extracted.rawMatch,
  })

  if (!insertResult.isNew) return // 処理済み

  const signal = await findSignalById(insertResult.id!)
  if (!signal) return

  log.info(
    `シグナル検出: ${signal.symbol} ${signal.direction} (tweet=${tweet.id}, author=${tweet.authorHandle})`,
  )

  // ③ スコアリング
  const confidence = await calculateConfidence(signal, {
    authorHandle: tweet.authorHandle,
  })
  const similar = await findSimilarSignals(signal, {
    authorHandle: tweet.authorHandle,
  })

  // ④ AI Decision Engine（Claude）で補強
  const claude = await evaluateWithClaude({
    signal: {
      symbol: signal.symbol,
      direction: signal.direction,
      entryPrice: signal.entryPrice,
      tp: signal.tp,
      sl: signal.sl,
      authorHandle: tweet.authorHandle,
      extractedAt: signal.extractedAt ?? new Date().toISOString(),
    },
    features: confidence.features.map((f) => ({
      name: f.name,
      value: f.value,
      sampleSize: f.sampleSize,
    })),
    similarSamples: similar.samples.slice(0, 5).map((s) => ({
      extractedAt: s.extractedAt,
      authorHandle: s.authorHandle,
      hitTp: s.hitTp,
      hitSl: s.hitSl,
    })),
    ruleBasedConfidence: confidence.finalConfidence,
  })

  // 信頼度を Claude の調整値で補正（フォールバック時は無補正）
  const adjustedConfidence = Math.max(
    0,
    Math.min(1, confidence.finalConfidence + claude.confidenceAdjustment),
  )

  // ⑤ 最終判定: Claude が SKIP/MANUAL_REVIEW を強制した場合は閾値より優先
  let decision: Decision = decideRouting(adjustedConfidence)
  if (!claude.usedFallback) {
    if (claude.decision === 'SKIP') decision = 'SKIP'
    if (claude.decision === 'MANUAL_REVIEW' && decision === 'NOTIFY') decision = 'MANUAL_REVIEW'
  }
  const needsManualReview = decision === 'MANUAL_REVIEW'

  const marketContext = {
    features: confidence.features,
    decayApplied: confidence.decayApplied,
    similarSamples: similar.samples.slice(0, 5),
    claude: {
      decision: claude.decision,
      confidenceAdjustment: claude.confidenceAdjustment,
      reasoning: claude.reasoning,
      usedFallback: claude.usedFallback,
    },
    adjustedConfidence,
  }

  const evalId = await insertEvaluation({
    signalId: signal.id!,
    traderWinrate: confidence.traderWinrate ?? undefined,
    similarPatternCount: similar.similarCount,
    similarPatternWinrate: similar.winRate ?? undefined,
    marketContextJson: JSON.stringify(marketContext),
    finalConfidence: adjustedConfidence,
    decision,
    reasoning: claude.reasoning || (needsManualReview ? '低信頼度につき手動確認推奨' : ''),
  })

  log.info(
    `  ルール=${confidence.finalConfidence.toFixed(3)} → ` +
    `Claude調整=${claude.confidenceAdjustment >= 0 ? '+' : ''}${claude.confidenceAdjustment.toFixed(2)} ` +
    `(${claude.usedFallback ? 'fallback' : claude.decision}) → 最終=${adjustedConfidence.toFixed(3)} → ${decision}`,
  )

  if (decision === 'SKIP') {
    await updateSignalStatus(signal.id!, 'SKIPPED')
    return
  }

  // MANUAL_REVIEW は通知のみ・MT5に流さない（REVIEW ステータスで保留）
  if (decision === 'MANUAL_REVIEW') {
    await updateSignalStatus(signal.id!, 'REVIEW')
  }

  // ⑤ TradingViewチャート画像取得（失敗してもフローは継続）
  let snapshotPath: string | undefined
  if (config.tradingview.snapshotEnabled) {
    const snapshot = await captureTradingViewSnapshot(signal.symbol, signal.id!).catch((err) => {
      log.warn('スナップショット取得スキップ', err)
      return null
    })
    snapshotPath = snapshot?.filePath
  }

  // ⑥ 通知（NOTIFY / MANUAL_REVIEW どちらも通知する）
  const text = formatEntryNotification({
    signal,
    confidence,
    similar,
    tweetUrl: `https://x.com/${tweet.authorHandle.replace(/^@/, '')}/status/${tweet.id}`,
    authorHandle: tweet.authorHandle,
    needsManualReview,
  })

  await notify({ evaluationId: evalId, text, imagePath: snapshotPath })
}

function decideRouting(confidence: number): Decision {
  if (confidence >= config.thresholds.notify) return 'NOTIFY'
  if (confidence >= config.thresholds.review) return 'MANUAL_REVIEW'
  return 'SKIP'
}
