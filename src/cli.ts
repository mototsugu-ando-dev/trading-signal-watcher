import { readFile } from 'node:fs/promises'
import { migrate } from './db/schema.js'
import { closeDb } from './db/connection.js'
import {
  listAccounts,
  upsertAccount,
  setEnabled,
} from './db/repositories/fetch-state.js'
import { listSignals } from './db/repositories/signals.js'
import { recordOutcome } from './db/repositories/outcomes.js'
import {
  insertOpenChatLog,
  listRecentOpenChatLogs,
  listOpenChatSenders,
  type OpenChatCategory,
} from './db/repositories/open-chat.js'
import { listAuthorSummaries, calcExpectancy } from './db/repositories/stats.js'
import { parseZoneJson, ZONE_EXTRACTION_PROMPT } from './zones/extractor.js'
import { savePineScript, generatePineScript } from './tradingview/pine-generator.js'
import { insertZoneAnalysis, listZoneAnalyses } from './db/repositories/zones.js'
import { classifyOpenChatMessage } from './openchat/classifier.js'
import { runOnce } from './scheduler/runner.js'
import { runDailySummary } from './scheduler/daily-summary.js'
import { log } from './logger.js'

interface ParsedArgs {
  command: string
  sub?: string
  positional: string[]
  flags: Record<string, string | boolean>
}

function parseArgs(argv: string[]): ParsedArgs {
  const [command = 'help', sub, ...rest] = argv
  const positional: string[] = []
  const flags: Record<string, string | boolean> = {}

  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!
    if (arg.startsWith('--')) {
      const key = arg.slice(2)
      const next = rest[i + 1]
      if (next && !next.startsWith('--')) {
        flags[key] = next
        i++
      } else {
        flags[key] = true
      }
    } else {
      positional.push(arg)
    }
  }

  return { command, sub, positional, flags }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))

  await migrate()

  switch (args.command) {
    case 'accounts':
      await accountsCommand(args)
      break
    case 'signals':
      await signalsCommand(args)
      break
    case 'outcome':
      await outcomeCommand(args)
      break
    case 'run-once':
      await runOnce()
      break
    case 'openchat':
      await openChatCommand(args)
      break
    case 'stats':
      await statsCommand(args)
      break
    case 'zones':
      await zonesCommand(args)
      break
    case 'daily-summary':
      await runDailySummary()
      break
    case 'help':
    default:
      printHelp()
  }

  await closeDb()
}

async function accountsCommand(args: ParsedArgs): Promise<void> {
  switch (args.sub) {
    case 'list': {
      const accounts = await listAccounts(false)
      if (accounts.length === 0) {
        console.log('（監視アカウントなし）')
        return
      }
      for (const a of accounts) {
        const status = a.enabled ? '有効' : '無効'
        console.log(`${a.account}\t[${status}]\tlast_id=${a.lastTweetId ?? '-'}\tlast_fetched=${a.lastFetchedAt ?? '-'}`)
      }
      break
    }
    case 'add': {
      const handle = args.positional[0]
      if (!handle) {
        console.error('Usage: cli accounts add @handle')
        process.exit(1)
      }
      await upsertAccount(handle, true)
      log.success(`追加: ${handle}`)
      break
    }
    case 'enable': {
      const handle = args.positional[0]
      if (!handle) {
        console.error('Usage: cli accounts enable @handle')
        process.exit(1)
      }
      await setEnabled(handle, true)
      log.success(`有効化: ${handle}`)
      break
    }
    case 'disable': {
      const handle = args.positional[0]
      if (!handle) {
        console.error('Usage: cli accounts disable @handle')
        process.exit(1)
      }
      await setEnabled(handle, false)
      log.success(`無効化: ${handle}`)
      break
    }
    default:
      console.log('Usage: cli accounts <list|add|enable|disable> [@handle]')
  }
}

async function signalsCommand(args: ParsedArgs): Promise<void> {
  switch (args.sub) {
    case 'list': {
      const limit = Number(args.flags.limit ?? 20)
      const signals = await listSignals(limit)
      if (signals.length === 0) {
        console.log('（シグナル無し）')
        return
      }
      for (const s of signals) {
        const parts = [
          `#${s.id}`,
          s.symbol,
          s.direction,
          s.entryPrice ? `entry=${s.entryPrice}` : '',
          s.tp ? `TP=${s.tp}` : '',
          s.sl ? `SL=${s.sl}` : '',
          `tweet=${s.tweetId}`,
          s.extractedAt ?? '',
        ].filter(Boolean)
        console.log(parts.join('\t'))
      }
      break
    }
    default:
      console.log('Usage: cli signals list [--limit N]')
  }
}

async function outcomeCommand(args: ParsedArgs): Promise<void> {
  const signalId = Number(args.positional[0])
  if (!signalId) {
    console.error('Usage: cli outcome <signalId> [--tp | --sl] [--pnl <pips>] [--notes "..."]')
    process.exit(1)
  }

  const hitTp = args.flags.tp === true ? true : undefined
  const hitSl = args.flags.sl === true ? true : undefined
  const pnlPips = args.flags.pnl ? Number(args.flags.pnl) : undefined
  const notes = typeof args.flags.notes === 'string' ? args.flags.notes : undefined

  await recordOutcome({
    signalId,
    hitTp,
    hitSl,
    pnlPips,
    notes,
    closedAt: new Date().toISOString(),
  })

  log.success(`outcome 記録: signal=${signalId} TP=${hitTp ?? '-'} SL=${hitSl ?? '-'} pnl=${pnlPips ?? '-'}`)
}

async function openChatCommand(args: ParsedArgs): Promise<void> {
  switch (args.sub) {
    case 'ingest': {
      const message = typeof args.flags.message === 'string' ? args.flags.message : undefined
      const sender = typeof args.flags.sender === 'string' ? args.flags.sender : undefined
      const id = typeof args.flags.id === 'string' ? args.flags.id : `manual-${Date.now()}`
      const forceCat = typeof args.flags.category === 'string'
        ? args.flags.category as OpenChatCategory
        : undefined

      if (!message) {
        console.error('Usage: cli openchat ingest --message "..." [--sender "name"] [--id <unique>] [--category PRE_ENTRY|ENTRY|RESULT|OTHER]')
        process.exit(1)
      }

      const classified = classifyOpenChatMessage(message)
      const category = forceCat ?? classified.category

      const result = await insertOpenChatLog({
        sourceMessageId: id,
        senderName: sender,
        category,
        rawText: message,
        parsedJson: JSON.stringify(classified.parsed),
      })

      if (!result.isNew) {
        log.warn(`重複: source_message_id=${id} は既存`)
      } else {
        log.success(`投入: id=${result.id} category=${category}`)
        console.log(`  parsed: ${JSON.stringify(classified.parsed)}`)
      }
      break
    }
    case 'classify': {
      const message = typeof args.flags.message === 'string' ? args.flags.message : undefined
      if (!message) {
        console.error('Usage: cli openchat classify --message "..."')
        process.exit(1)
      }
      const classified = classifyOpenChatMessage(message)
      console.log(JSON.stringify(classified, null, 2))
      break
    }
    case 'list': {
      const limit = Number(args.flags.limit ?? 30)
      const cat = typeof args.flags.category === 'string'
        ? args.flags.category as OpenChatCategory
        : undefined
      const logs = await listRecentOpenChatLogs({ limit, category: cat })
      if (logs.length === 0) {
        console.log('（OpenChatログなし）')
        return
      }
      for (const l of logs) {
        const head = l.rawText.replace(/\n/g, ' ').slice(0, 60)
        console.log(`#${l.id}\t${l.category}\t${l.senderName ?? '-'}\t${head}`)
      }
      break
    }
    case 'senders': {
      const senders = await listOpenChatSenders()
      if (senders.length === 0) {
        console.log('（配信者データなし）')
        return
      }
      for (const s of senders) {
        console.log(`${s.senderName}\tpre=${s.preEntryCount}\tentry=${s.entryCount}\tresult=${s.resultCount}`)
      }
      break
    }
    default:
      console.log('Usage: cli openchat <ingest|classify|list|senders> [options]')
  }
}

async function statsCommand(args: ParsedArgs): Promise<void> {
  switch (args.sub) {
    case 'authors': {
      const days = Number(args.flags.days ?? 90)
      const authors = await listAuthorSummaries({ lookbackDays: days })
      if (authors.length === 0) {
        console.log(`（直近${days}日のシグナルデータなし）`)
        return
      }
      console.log(`配信者勝率（直近${days}日）`)
      console.log('handle\ttotal\tevaluated\ttp_hits\twin_rate')
      for (const a of authors) {
        const wr = a.winRate === null ? '-' : (a.winRate * 100).toFixed(1) + '%'
        console.log(`${a.authorHandle}\t${a.total}\t${a.evaluated}\t${a.tpHits}\t${wr}`)
      }
      break
    }
    case 'report': {
      const days = Number(args.flags.days ?? 90)
      const rr = Number(args.flags.rr ?? 2.0)
      const authors = await listAuthorSummaries({ lookbackDays: days })
      if (authors.length === 0) {
        console.log(`（直近${days}日のシグナルデータなし）`)
        return
      }
      console.log(`\n=== 勝率・期待値レポート（直近${days}日 / RR=${rr}） ===\n`)
      console.log('handle\t\twin_rate\texpectancy\ttotal\tevaluated')
      for (const a of authors) {
        const wr = a.winRate
        const wrStr = wr === null ? '-\t' : (wr * 100).toFixed(1) + '%\t'
        const exStr = wr === null ? '-' : calcExpectancy(wr, rr).toFixed(3)
        console.log(`${a.authorHandle}\t${wrStr}\t${exStr}\t\t${a.total}\t${a.evaluated}`)
      }
      console.log('\n期待値 > 0 なら長期的にプラス。RRは --rr オプションで変更可能。')
      break
    }
    default:
      console.log('Usage: cli stats <authors|report> [--days N] [--rr N]')
  }
}

async function zonesCommand(args: ParsedArgs): Promise<void> {
  switch (args.sub) {
    case 'prompt': {
      const textFlag = typeof args.flags.text === 'string' ? args.flags.text : undefined
      const textFile = typeof args.flags['text-file'] === 'string' ? args.flags['text-file'] : undefined
      let text = textFlag
      if (textFile) {
        try {
          text = await readFile(textFile, 'utf8')
        } catch (err) {
          console.error(`ファイル読み込みエラー: ${textFile}`)
          process.exit(1)
        }
      }
      console.log('=== Claude に貼り付けるプロンプト ===\n')
      console.log(ZONE_EXTRACTION_PROMPT)
      if (text) {
        console.log(`\n【解析対象】\n${text}`)
      }
      console.log('\n=====================================')
      console.log('上記をコピーして claude.ai に貼り付け、返ってきた JSON を次のコマンドに渡してください:')
      console.log('npm run cli -- zones from-json --json \'{"buy_zone":...}\' [--pair XAUUSD]')
      break
    }
    case 'from-json': {
      const jsonStr = typeof args.flags.json === 'string' ? args.flags.json : undefined
      const pair = typeof args.flags.pair === 'string' ? args.flags.pair : 'XAUUSD'
      const tweetId = typeof args.flags['tweet-id'] === 'string' ? args.flags['tweet-id'] : undefined
      const noSave = args.flags['no-save'] === true

      if (!jsonStr) {
        console.error('Usage: cli zones from-json --json \'{"buy_zone":[...],...}\' [--pair XAUUSD] [--tweet-id ID] [--no-save]')
        process.exit(1)
      }

      let rawJson: Record<string, unknown>
      try {
        rawJson = JSON.parse(jsonStr) as Record<string, unknown>
      } catch {
        console.error('JSON パースエラー: 有効な JSON を指定してください')
        process.exit(1)
      }

      const zones = parseZoneJson(rawJson, pair)

      console.log('\n--- 解析結果 ---')
      console.log(JSON.stringify(zones, null, 2))

      if (!noSave) {
        const label = tweetId ?? 'manual'
        const filepath = await savePineScript(zones, label)

        await insertZoneAnalysis({
          tweetId,
          source: tweetId ? 'x' : 'manual',
          zones,
          pineScriptPath: filepath,
        })

        console.log(`\nPine Script 保存先: ${filepath}`)
        console.log('TradingView の Pine Script エディタに貼り付けてください。')
      } else {
        console.log('\n--- Pine Script ---')
        console.log(generatePineScript(zones))
      }
      break
    }
    case 'list': {
      const limit = Number(args.flags.limit ?? 20)
      const zones = await listZoneAnalyses(limit)
      if (zones.length === 0) {
        console.log('（ゾーン分析データなし）')
        return
      }
      console.log('id\tpair\tsource\tbuyZone\tsl\tpine\tanalyzedAt')
      for (const z of zones) {
        const bz = z.buyZone ? `${z.buyZone[0]}-${z.buyZone[1]}` : '-'
        const pine = z.pineScriptPath ? '✓' : '-'
        console.log(`${z.id}\t${z.pair}\t${z.source}\t${bz}\t${z.sl ?? '-'}\t${pine}\t${z.analyzedAt}`)
      }
      break
    }
    default:
      console.log('Usage: cli zones <prompt|from-json|list> [options]')
  }
}

function printHelp(): void {
  console.log(`
trading-signal-watcher CLI

Usage:
  npm run cli -- <command> [options]

Commands:
  accounts list                       監視アカウント一覧
  accounts add @handle                監視アカウント追加
  accounts enable @handle             有効化
  accounts disable @handle            無効化

  signals list [--limit N]            検出済みシグナル一覧

  outcome <signalId> --tp             TP到達を記録（手動入力）
  outcome <signalId> --sl             SL到達を記録
  outcome <signalId> --pnl 20         損益（pips）を記録

  openchat ingest --message "..." [--sender NAME] [--id ID] [--category CAT]
                                      OpenChatメッセージを手動投入
  openchat classify --message "..."   分類器の動作確認のみ
  openchat list [--limit N] [--category CAT]
                                      OpenChatログ一覧
  openchat senders                    配信者別の集計表示

  stats authors [--days N]            配信者別勝率（X+OpenChat統合）
  stats report [--days N] [--rr N]   勝率＋期待値レポート（RRデフォルト2.0）

  zones prompt [--text "投稿テキスト" | --text-file path]
                                      claude.ai に貼るプロンプトを出力（複数行は --text-file 推奨）
  zones from-json --json '{"buy_zone":[...],...}' [--pair XAUUSD] [--tweet-id ID] [--no-save]
                                      Claude の JSON 出力から Pine Script 生成・保存
  zones list [--limit N]              ゾーン分析履歴一覧

  run-once                            1バッチだけ手動実行（テスト用）
`)
}

main().catch((err) => {
  log.error('CLI エラー', err)
  process.exit(1)
})
