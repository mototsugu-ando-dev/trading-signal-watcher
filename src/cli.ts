import { migrate } from './db/schema.js'
import { closeDb } from './db/connection.js'
import {
  listAccounts,
  upsertAccount,
  setEnabled,
} from './db/repositories/fetch-state.js'
import { listSignals } from './db/repositories/signals.js'
import { recordOutcome } from './db/repositories/outcomes.js'
import { runOnce } from './scheduler/runner.js'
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

  run-once                            1バッチだけ手動実行（テスト用）
`)
}

main().catch((err) => {
  log.error('CLI エラー', err)
  process.exit(1)
})
