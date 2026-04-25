import type { SignalRow } from '../db/repositories/signals.js'

export interface ConfidenceResult {
  finalConfidence: number
  traderWinrate: number | null
  similarPatternCount: number
  similarPatternWinrate: number | null
}

/**
 * 第1段階スタブ: データ蓄積前なのでニュートラル値（0.5）を返す。
 *
 * 蓄積後（数十件以上）に以下の特徴量を有効化する想定:
 *   1. トレーダー総合勝率（重み 0.30）
 *   2. 銘柄×トレーダー勝率（重み 0.20）
 *   3. 時間帯一致（重み 0.15）
 *   4. LONG/SHORT別勝率（重み 0.10）
 *   5. RAG類似パターン勝率（重み 0.25）
 */
export async function calculateConfidence(_signal: SignalRow): Promise<ConfidenceResult> {
  return {
    finalConfidence: 0.5,
    traderWinrate: null,
    similarPatternCount: 0,
    similarPatternWinrate: null,
  }
}
