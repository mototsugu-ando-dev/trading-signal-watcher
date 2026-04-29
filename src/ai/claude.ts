import Anthropic from '@anthropic-ai/sdk'
import { config } from '../config.js'
import { log } from '../logger.js'

let clientInstance: Anthropic | null = null

function getClient(): Anthropic {
  if (clientInstance) return clientInstance
  if (!config.anthropic.apiKey) {
    throw new Error('ANTHROPIC_API_KEY が未設定です')
  }
  clientInstance = new Anthropic({ apiKey: config.anthropic.apiKey })
  return clientInstance
}

// 1日のClaude呼び出しコスト（input+outputトークン基準・概算）を追跡
interface DailyUsage {
  date: string
  inputTokens: number
  outputTokens: number
  callCount: number
}

let dailyUsage: DailyUsage = newDailyUsage()

function newDailyUsage(): DailyUsage {
  return { date: todayStr(), inputTokens: 0, outputTokens: 0, callCount: 0 }
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10)
}

function rotateDailyUsage(): void {
  if (dailyUsage.date !== todayStr()) {
    dailyUsage = newDailyUsage()
  }
}

// 概算コスト試算: claude-haiku-4-5 (input $1/MTok, output $5/MTok)
function estimateCostUsd(input: number, output: number): number {
  return (input / 1_000_000) * 1.0 + (output / 1_000_000) * 5.0
}

export interface ClaudeDecision {
  decision: 'NOTIFY' | 'MANUAL_REVIEW' | 'SKIP'
  confidenceAdjustment: number  // -0.3..+0.3
  reasoning: string
  raw?: string
  usedFallback: boolean
}

export interface ClaudeDecisionInput {
  signal: {
    symbol: string
    direction: 'LONG' | 'SHORT'
    entryPrice?: number | null
    tp?: number | null
    sl?: number | null
    authorHandle: string
    extractedAt: string
  }
  features: Array<{
    name: string
    value: number | null
    sampleSize: number
  }>
  similarSamples: Array<{
    extractedAt: string
    authorHandle: string
    hitTp: boolean | null
    hitSl: boolean | null
  }>
  ruleBasedConfidence: number
  openChatContext?: string
}

const SYSTEM_PROMPT = `あなたはFXトレードシグナルの妥当性を評価する専門家です。
ルールベースで算出された信頼度・過去の類似パターン・配信者勝率を踏まえて、最終判断を出してください。

出力は厳密なJSONのみ。以下の形式:
{
  "decision": "NOTIFY" | "MANUAL_REVIEW" | "SKIP",
  "confidenceAdjustment": -0.3..+0.3 の数値,
  "reasoning": "判断理由を日本語で50字以内"
}

判断基準:
- ルールベース信頼度が0.7以上で類似パターンも勝率高ければ NOTIFY
- 統計が薄いがシグナル自体が破綻していないなら MANUAL_REVIEW
- 過去の同条件で連敗・配信者勝率が著しく低い・SL/TP比率が極端に悪いなら SKIP
`.trim()

/**
 * Claude APIで最終判断を補強する。
 * - APIキー未設定 / コスト上限超過 / API失敗時はフォールバック（usedFallback=true）。
 */
export async function evaluateWithClaude(
  input: ClaudeDecisionInput,
): Promise<ClaudeDecision> {
  if (!config.anthropic.enabled || !config.anthropic.apiKey) {
    return fallback(input, '無効化または APIキー未設定')
  }

  rotateDailyUsage()

  // コスト上限チェック（USD/日）
  const currentCostUsd = estimateCostUsd(dailyUsage.inputTokens, dailyUsage.outputTokens)
  if (currentCostUsd >= config.anthropic.dailyLimitUsd) {
    log.warn(`Claude日次上限到達: $${currentCostUsd.toFixed(4)} / $${config.anthropic.dailyLimitUsd}`)
    return fallback(input, '日次コスト上限到達')
  }

  const userPrompt = buildUserPrompt(input)

  try {
    const client = getClient()
    const res = await Promise.race([
      client.messages.create({
        model: config.anthropic.model,
        max_tokens: 300,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userPrompt }],
      }),
      timeoutPromise<Anthropic.Message>(config.anthropic.timeoutMs, 'Claude API timeout'),
    ])

    dailyUsage.inputTokens += res.usage?.input_tokens ?? 0
    dailyUsage.outputTokens += res.usage?.output_tokens ?? 0
    dailyUsage.callCount++

    const text = (res.content[0]?.type === 'text' ? res.content[0].text : '').trim()
    const parsed = parseClaudeResponse(text)
    if (!parsed) {
      log.warn(`Claude応答パース失敗: ${text.slice(0, 100)}`)
      return fallback(input, '応答パース失敗', text)
    }

    return { ...parsed, raw: text, usedFallback: false }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    log.warn(`Claude API失敗: ${message}`)
    return fallback(input, message)
  }
}

function buildUserPrompt(input: ClaudeDecisionInput): string {
  const featureLines = input.features.map((f) => {
    const v = f.value === null ? 'データ不足' : f.value.toFixed(3)
    return `  - ${f.name}: 値=${v} サンプル=${f.sampleSize}`
  }).join('\n')

  const sampleLines = input.similarSamples.slice(0, 5).map((s) => {
    const result = s.hitTp === true ? 'TP' : s.hitSl === true ? 'SL' : '未確定'
    return `  - ${s.extractedAt} (${s.authorHandle}): ${result}`
  }).join('\n') || '  （該当サンプルなし）'

  return `## 評価対象シグナル
symbol: ${input.signal.symbol}
direction: ${input.signal.direction}
entryPrice: ${input.signal.entryPrice ?? 'なし'}
tp: ${input.signal.tp ?? 'なし'}
sl: ${input.signal.sl ?? 'なし'}
配信者: ${input.signal.authorHandle}
発生時刻: ${input.signal.extractedAt}

## ルールベース信頼度
${input.ruleBasedConfidence.toFixed(3)}

## 特徴量別勝率
${featureLines || '  （特徴量なし）'}

## 直近の類似サンプル
${sampleLines}
${input.openChatContext ? `\n## OpenChat補助コンテキスト\n${input.openChatContext}` : ''}

JSONのみで応答してください。`
}

function parseClaudeResponse(text: string): Omit<ClaudeDecision, 'raw' | 'usedFallback'> | null {
  // テキストの中からJSONを抽出
  const match = text.match(/\{[\s\S]*\}/)
  if (!match) return null

  try {
    const obj = JSON.parse(match[0]) as Record<string, unknown>
    const decision = obj.decision as string
    if (decision !== 'NOTIFY' && decision !== 'MANUAL_REVIEW' && decision !== 'SKIP') return null
    const adj = typeof obj.confidenceAdjustment === 'number' ? obj.confidenceAdjustment : 0
    const reasoning = typeof obj.reasoning === 'string' ? obj.reasoning : ''
    return {
      decision,
      confidenceAdjustment: Math.max(-0.3, Math.min(0.3, adj)),
      reasoning,
    }
  } catch {
    return null
  }
}

function fallback(_input: ClaudeDecisionInput, reason: string, raw?: string): ClaudeDecision {
  return {
    decision: 'MANUAL_REVIEW',
    confidenceAdjustment: 0,
    reasoning: `Claude評価フォールバック: ${reason}`,
    raw,
    usedFallback: true,
  }
}

function timeoutPromise<T>(ms: number, label: string): Promise<T> {
  return new Promise((_resolve, reject) => {
    setTimeout(() => reject(new Error(label)), ms)
  })
}

export function getClaudeUsageToday(): DailyUsage & { estimatedCostUsd: number } {
  rotateDailyUsage()
  return {
    ...dailyUsage,
    estimatedCostUsd: estimateCostUsd(dailyUsage.inputTokens, dailyUsage.outputTokens),
  }
}
