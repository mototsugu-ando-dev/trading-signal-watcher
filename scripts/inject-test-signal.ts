/**
 * MT5連携テスト用：PENDING 状態のシグナルを1件直接投入する。
 *
 * 使い方:
 *   npx tsx scripts/inject-test-signal.ts            # LONG（既定）
 *   npx tsx scripts/inject-test-signal.ts --short    # SHORT
 *   npx tsx scripts/inject-test-signal.ts --no-tpsl  # SL/TPなしで発注（推奨：初回テスト時）
 *
 * 注意：本番運用では使用しない。Node.jsプロセス（npm run dev / start）と
 * 別プロセスでDB書き込みする形になるため、Node.js側を一旦止めてから実行する。
 */
import { migrate } from '../src/db/schema.js'
import { ingestTweet } from '../src/db/repositories/tweets.js'
import { insertSignal } from '../src/db/repositories/signals.js'
import { insertEvaluation } from '../src/db/repositories/evaluations.js'
import { log } from '../src/logger.js'

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  const isShort = argv.includes('--short')
  const noTpSl = argv.includes('--no-tpsl')

  await migrate()

  const ts = new Date().toISOString()
  const tweetId = `test-${Date.now()}`

  await ingestTweet({
    id: tweetId,
    authorHandle: '@test_injector',
    text: `テスト投入: ${isShort ? 'XAUUSD SHORT' : 'XAUUSD LONG'} (${ts})`,
    postedAt: ts,
  })

  const direction = isShort ? 'SHORT' : 'LONG'

  const result = await insertSignal({
    tweetId,
    symbol: 'XAUUSD',
    direction,
    entryPrice: undefined,
    tp: noTpSl ? undefined : (isShort ? 2500 : 5000),
    sl: noTpSl ? undefined : (isShort ? 5000 : 2500),
    rawMatch: 'manual injection for MT5 test',
  })

  if (!result.isNew || !result.id) {
    log.error('signal挿入失敗')
    process.exit(1)
  }

  await insertEvaluation({
    signalId: result.id,
    finalConfidence: 0.99,
    decision: 'NOTIFY',
    reasoning: 'manual MT5 test injection',
  })

  log.success(
    `投入完了: signal_id=${result.id} symbol=XAUUSD direction=${direction} tp/sl=${noTpSl ? 'none' : 'set'}`,
  )
  log.info('EAが10秒以内にポーリングして OrderSend するはずです（MT5の取引タブとエキスパートタブを確認）')
}

main().catch((err) => {
  log.error('エラー', err)
  process.exit(1)
})
