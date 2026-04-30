/**
 * クロスプラットフォーム OpenChat クリップボード監視スクリプト
 *
 * LINE OpenChat でメッセージを「コピー」すると自動検知して
 * /api/openchat/ingest に POST する。Windows / Mac 両対応。
 *
 * 使い方:
 *   npx tsx scripts/openchat-clipboard-watcher.ts
 *
 * pm2 で常駐させたい場合:
 *   pm2 start --name openchat-watcher --interpreter "node" \
 *     --interpreter-args "--import tsx/esm" scripts/openchat-clipboard-watcher.ts
 */

import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')

// .env 読み込み
function loadEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  try {
    const lines = readFileSync(resolve(ROOT, '.env'), 'utf-8').split('\n')
    for (const line of lines) {
      const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/)
      if (m) env[m[1]!] = m[2]!.trim()
    }
  } catch {
    console.error('ERROR: .env が見つかりません')
    process.exit(1)
  }
  return env
}

const env = loadEnv()
const API_TOKEN = env['API_TOKEN'] ?? ''
const API_PORT = env['API_PORT'] ?? '3000'
const API_HOST = env['API_HOST'] ?? '127.0.0.1'
const ENDPOINT = `http://${API_HOST}:${API_PORT}/api/openchat/ingest`
const MIN_LEN = 10
const POLL_MS = 1000

if (!API_TOKEN) {
  console.error('ERROR: API_TOKEN が .env に設定されていません')
  process.exit(1)
}

function readClipboard(): string {
  try {
    if (process.platform === 'win32') {
      return execSync('powershell -NoProfile -Command "Get-Clipboard"', {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      }).replace(/\r\n/g, '\n').trimEnd()
    } else {
      return execSync('pbpaste', { encoding: 'utf8' }).trimEnd()
    }
  } catch {
    return ''
  }
}

async function postToApi(message: string, msgId: string): Promise<void> {
  const payload = JSON.stringify({
    sourceMessageId: msgId,
    message,
    sourceChat: 'clipboard',
  })

  const resp = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-KEY': API_TOKEN,
    },
    body: payload,
  })

  const data = await resp.json() as { success: boolean; data?: { category: string } }

  const now = new Date().toLocaleTimeString('ja-JP', { hour12: false })
  if (data.success) {
    console.log(`${now} ✓ category=${data.data?.category ?? '?'} len=${message.length}`)
  } else {
    console.log(`${now} ✗ 投入失敗:`, data)
  }
}

console.log('OpenChat クリップボード監視を開始')
console.log(`  platform: ${process.platform}`)
console.log(`  endpoint: ${ENDPOINT}`)
console.log('  Ctrl+C で終了')
console.log('')

let lastText = ''

setInterval(async () => {
  const current = readClipboard()
  if (!current || current === lastText || current.length < MIN_LEN) return

  lastText = current
  const msgId = `clipboard-${Date.now()}-${process.pid}`

  try {
    await postToApi(current, msgId)
  } catch (err) {
    const now = new Date().toLocaleTimeString('ja-JP', { hour12: false })
    console.log(`${now} ✗ POST エラー:`, err)
  }
}, POLL_MS)
