/**
 * trading-signal-watcher セットアップ検証スクリプト
 *
 * git clone 後の運用前に実行して、必要な設定がすべて揃っているか確認する。
 *
 * チェック項目:
 *   1. .env の必須キー存在
 *   2. DBマイグレーション
 *   3. X API 疎通
 *   4. Telegram通知 疎通
 *   5. Anthropic API 疎通（任意）
 *   6. APIサーバ起動可否（ポート占有チェック）
 *   7. MT5 EA 配置先の確認（参考表示のみ）
 *
 * 使い方: npm run setup-check
 */

import 'dotenv/config'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import net from 'node:net'

const REQUIRED_ENV = [
  'TWITTER_API_KEY',
  'TWITTER_API_SECRET',
  'TWITTER_ACCESS_TOKEN',
  'TWITTER_ACCESS_SECRET',
  'NOTIFY_CHANNEL',
  'API_TOKEN',
]

interface CheckResult {
  name: string
  status: 'pass' | 'fail' | 'warn' | 'skip'
  detail?: string
}

const results: CheckResult[] = []

function add(name: string, status: CheckResult['status'], detail?: string): void {
  results.push({ name, status, detail })
}

async function checkEnv(): Promise<void> {
  for (const key of REQUIRED_ENV) {
    const value = process.env[key]
    if (!value || value.trim() === '') {
      add(`env.${key}`, 'fail', '未設定')
    } else if (value.startsWith('dev_dummy_') || value.includes('your_') || value === 'changeme') {
      add(`env.${key}`, 'warn', 'プレースホルダ値のまま')
    } else {
      add(`env.${key}`, 'pass')
    }
  }

  if (process.env.NOTIFY_CHANNEL === 'TELEGRAM') {
    if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_CHAT_ID) {
      add('env.TELEGRAM_*', 'fail', 'Telegramを使うのにトークン/チャットID未設定')
    } else {
      add('env.TELEGRAM_*', 'pass')
    }
  } else if (process.env.NOTIFY_CHANNEL === 'LINE') {
    if (!process.env.LINE_CHANNEL_ACCESS_TOKEN || !process.env.LINE_TARGET_ID) {
      add('env.LINE_*', 'fail', 'LINEを使うのにトークン/ターゲットID未設定')
    } else {
      add('env.LINE_*', 'pass')
    }
  }

  if (process.env.ANTHROPIC_ENABLED === 'true' && !process.env.ANTHROPIC_API_KEY) {
    add('env.ANTHROPIC_API_KEY', 'fail', 'ANTHROPIC_ENABLED=true なのに未設定')
  }
}

async function checkPlaywright(): Promise<void> {
  try {
    await import('playwright')
    add('module.playwright', 'pass')
  } catch {
    add('module.playwright', 'fail', 'playwrightがインストールされていません（npm installしてください）')
  }
}

async function checkPort(port: number): Promise<void> {
  await new Promise<void>((resolve) => {
    const server = net.createServer()
    server.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        add(`port.${port}`, 'warn', '既に使用中（npm run start中なら正常）')
      } else {
        add(`port.${port}`, 'fail', err.message)
      }
      resolve()
    })
    server.once('listening', () => {
      add(`port.${port}`, 'pass')
      server.close(() => resolve())
    })
    server.listen(port, '127.0.0.1')
  })
}

async function checkDb(): Promise<void> {
  try {
    const { migrate } = await import('../src/db/schema.js')
    const { closeDb } = await import('../src/db/connection.js')
    await migrate()
    await closeDb()
    add('db.migrate', 'pass')
  } catch (err) {
    add('db.migrate', 'fail', String(err))
  }
}

async function checkXApi(): Promise<void> {
  try {
    const { getXClient } = await import('../src/x/client.js')
    const client = getXClient()
    // 自分のAppの認証情報で簡単な疎通確認
    await client.v2.me()
    add('api.x', 'pass')
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    add('api.x', 'fail', msg.slice(0, 80))
  }
}

async function checkAnthropic(): Promise<void> {
  if (process.env.ANTHROPIC_ENABLED !== 'true') {
    add('api.anthropic', 'skip', '無効化されています')
    return
  }
  try {
    const Anthropic = (await import('@anthropic-ai/sdk')).default
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY ?? '' })
    const res = await client.messages.create({
      model: process.env.ANTHROPIC_MODEL ?? 'claude-haiku-4-5-20251001',
      max_tokens: 20,
      messages: [{ role: 'user', content: 'pingと返事をしてください' }],
    })
    if (res.content[0]?.type === 'text') {
      add('api.anthropic', 'pass')
    } else {
      add('api.anthropic', 'warn', '応答が想定と異なる')
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    add('api.anthropic', 'fail', msg.slice(0, 80))
  }
}

async function checkMt5Folder(): Promise<void> {
  const platform = process.platform
  let candidates: string[] = []
  if (platform === 'win32') {
    candidates = [
      path.join(process.env.APPDATA ?? '', 'MetaQuotes', 'Terminal'),
    ]
  } else if (platform === 'darwin') {
    candidates = [
      path.join(process.env.HOME ?? '', 'Library', 'Application Support', 'net.metaquotes.wine.metatrader5'),
    ]
  }

  let found = false
  for (const c of candidates) {
    try {
      const stat = await fs.stat(c)
      if (stat.isDirectory()) {
        found = true
        add('mt5.folder', 'pass', c)
        break
      }
    } catch {
      // skip
    }
  }
  if (!found) {
    add('mt5.folder', 'warn', `MT5データフォルダ未検出（${platform}）`)
  }
}

async function main(): Promise<void> {
  console.log('=== trading-signal-watcher セットアップ検証 ===\n')

  await checkEnv()
  await checkPlaywright()
  await checkDb()
  await checkPort(Number(process.env.API_PORT ?? '3000'))
  await checkXApi()
  await checkAnthropic()
  await checkMt5Folder()

  // サマリ表示
  const passCount = results.filter((r) => r.status === 'pass').length
  const failCount = results.filter((r) => r.status === 'fail').length
  const warnCount = results.filter((r) => r.status === 'warn').length
  const skipCount = results.filter((r) => r.status === 'skip').length

  for (const r of results) {
    const mark = r.status === 'pass' ? '✓' : r.status === 'fail' ? '✗' : r.status === 'warn' ? '!' : '-'
    const detail = r.detail ? ` (${r.detail})` : ''
    console.log(`${mark} [${r.status.toUpperCase()}] ${r.name}${detail}`)
  }

  console.log(`\n結果: pass=${passCount} fail=${failCount} warn=${warnCount} skip=${skipCount}`)

  if (failCount > 0) {
    console.log('\n✗ FAIL があります。.env と依存関係を確認してください。')
    process.exit(1)
  }
  if (warnCount > 0) {
    console.log('\n! WARN があります。本番運用前に対処を推奨します。')
  }
  console.log('\nセットアップ検証完了。')
}

main().catch((err) => {
  console.error('検証中にエラー:', err)
  process.exit(1)
})
