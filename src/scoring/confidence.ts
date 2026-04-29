import type { SignalRow } from '../db/repositories/signals.js'
import {
  getAuthorWinrate,
  getAuthorSymbolDirectionWinrate,
  getHourBucketWinrate,
  getDirectionWinrate,
  getCachedWinrate,
} from '../db/repositories/stats.js'
import { findSimilarSignals } from '../rag/search.js'

export interface ConfidenceFeature {
  name: string
  weight: number
  value: number | null
  sampleSize: number
}

export interface ConfidenceResult {
  finalConfidence: number
  traderWinrate: number | null
  similarPatternCount: number
  similarPatternWinrate: number | null
  features: ConfidenceFeature[]
  decayApplied: boolean
}

const DEFAULT_NEUTRAL = 0.5

/**
 * 重み付き信頼度算出（Phase 2-α 本実装）。
 *
 * 5特徴量を加重平均する:
 *   1. trader総合勝率                  weight 0.30
 *   2. trader × symbol × direction勝率  weight 0.20
 *   3. 時間帯（hour bucket）一致         weight 0.15
 *   4. direction別勝率                 weight 0.10
 *   5. RAG類似パターン勝率              weight 0.25
 *
 * データ不足の特徴量は除外して有効重みで再正規化する。
 * 全特徴量がデータ不足の場合は 0.5（ニュートラル）を返す。
 */
export async function calculateConfidence(
  signal: SignalRow,
  options: { authorHandle?: string } = {},
): Promise<ConfidenceResult> {
  const author = options.authorHandle
  const features: ConfidenceFeature[] = []

  const extractedAtIso = signal.extractedAt ?? new Date().toISOString()
  const jstHour = (new Date(extractedAtIso).getUTCHours() + 9) % 24

  // 1. trader総合勝率（pattern_statsキャッシュ優先・無ければライブ集計）
  if (author) {
    const cached = await getCachedWinrate('author_overall', author)
    const r = cached ?? (await getAuthorWinrate(author))
    features.push({
      name: 'trader_overall',
      weight: 0.30,
      value: r.winRate,
      sampleSize: r.evaluatedCount,
    })
  }

  // 2. trader × symbol × direction
  if (author) {
    const r = await getAuthorSymbolDirectionWinrate(author, signal.symbol, signal.direction)
    features.push({
      name: 'trader_symbol_direction',
      weight: 0.20,
      value: r.winRate,
      sampleSize: r.evaluatedCount,
    })
  }

  // 3. 時間帯一致（pattern_statsキャッシュ優先・author絞り無しの全体時間帯統計）
  {
    const cached = await getCachedWinrate('hour_overall', String(jstHour))
    const r = cached ?? (await getHourBucketWinrate(jstHour, { authorHandle: author }))
    features.push({
      name: 'hour_bucket',
      weight: 0.15,
      value: r.winRate,
      sampleSize: r.evaluatedCount,
    })
  }

  // 4. direction別勝率
  {
    const r = await getDirectionWinrate(signal.direction, { authorHandle: author })
    features.push({
      name: 'direction',
      weight: 0.10,
      value: r.winRate,
      sampleSize: r.evaluatedCount,
    })
  }

  // 5. RAG類似パターン勝率
  const similar = await findSimilarSignals(signal, {
    authorHandle: author,
    hour: jstHour,
  })
  features.push({
    name: 'rag_similar',
    weight: 0.25,
    value: similar.winRate,
    sampleSize: similar.evaluatedCount,
  })

  // 加重平均（データ不足の特徴量は除外）
  const validFeatures = features.filter((f) => f.value !== null)
  let finalConfidence = DEFAULT_NEUTRAL
  let decayApplied = false

  if (validFeatures.length === 0) {
    decayApplied = true
  } else {
    const totalWeight = validFeatures.reduce((s, f) => s + f.weight, 0)
    const weighted = validFeatures.reduce((s, f) => s + f.weight * (f.value as number), 0)
    finalConfidence = weighted / totalWeight

    // データ不足のときは 0.5 寄りに減衰
    if (totalWeight < 0.5) {
      const blendRatio = totalWeight / 0.5
      finalConfidence = blendRatio * finalConfidence + (1 - blendRatio) * DEFAULT_NEUTRAL
      decayApplied = true
    }
  }

  // 安全網: 0..1 にクランプ
  finalConfidence = Math.max(0, Math.min(1, finalConfidence))

  const traderOverall = features.find((f) => f.name === 'trader_overall')

  return {
    finalConfidence,
    traderWinrate: traderOverall?.value ?? null,
    similarPatternCount: similar.similarCount,
    similarPatternWinrate: similar.winRate ?? null,
    features,
    decayApplied,
  }
}
