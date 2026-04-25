import { runScrape, type FetchedTweet } from '../x/monitor.js'
import { extractSignal } from '../signals/extractor.js'
import { insertSignal, findSignalById } from '../db/repositories/signals.js'
import { calculateConfidence } from '../scoring/confidence.js'
import { findSimilarSignals } from '../rag/search.js'
import { insertEvaluation, type Decision } from '../db/repositories/evaluations.js'
import { formatEntryNotification } from '../notify/formatter.js'
import { notify } from '../notify/index.js'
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

  // 取得した新規ツイートのみ取り出して処理
  // 最新N件を取り直し、未処理のものを順に処理する設計でもよいが、
  // ここでは scrape の戻り値ではなく DB を直接読みに行く方が冪等性が高い

  await processNewTweets(scrape.newTweets)

  log.info('=== バッチ終了 ===')
}

async function processNewTweets(_newCount: number): Promise<void> {
  // 直近N件の新規ツイートを取得 → 各々を抽出→スコアリング→通知
  // signals テーブルに無いツイートだけ処理
  const { listRecentTweets } = await import('../db/repositories/tweets.js')
  const recentTweets = await listRecentTweets(50)

  for (const tweet of recentTweets) {
    await processTweet(tweet)
  }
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
  const confidence = await calculateConfidence(signal)
  const similar = await findSimilarSignals(signal)

  // ④ 判定
  const decision = decideRouting(confidence.finalConfidence)
  const needsManualReview = decision === 'MANUAL_REVIEW'

  const evalId = await insertEvaluation({
    signalId: signal.id!,
    traderWinrate: confidence.traderWinrate ?? undefined,
    similarPatternCount: similar.similarCount,
    similarPatternWinrate: similar.winRate ?? undefined,
    finalConfidence: confidence.finalConfidence,
    decision,
    reasoning: needsManualReview ? '低信頼度につき手動確認推奨' : '',
  })

  if (decision === 'SKIP') {
    log.info(`  → SKIP（信頼度 ${confidence.finalConfidence}）`)
    return
  }

  // ⑤ 通知（NOTIFY / MANUAL_REVIEW どちらも通知する）
  const text = formatEntryNotification({
    signal,
    confidence,
    similar,
    tweetUrl: `https://x.com/${tweet.authorHandle.replace(/^@/, '')}/status/${tweet.id}`,
    authorHandle: tweet.authorHandle,
    needsManualReview,
  })

  await notify({ evaluationId: evalId, text })
}

function decideRouting(confidence: number): Decision {
  if (confidence >= config.thresholds.notify) return 'NOTIFY'
  if (confidence >= config.thresholds.review) return 'MANUAL_REVIEW'
  return 'SKIP'
}
