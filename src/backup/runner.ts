import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import { saveDb } from '../db/connection.js'
import { log } from '../logger.js'

const exec = promisify(execFile)

export async function runBackup(): Promise<void> {
  log.info('=== バックアップ開始 ===')

  await saveDb()

  const scriptPath = path.resolve(process.cwd(), 'scripts/backup.sh')

  try {
    const { stdout, stderr } = await exec('bash', [scriptPath], {
      cwd: process.cwd(),
      env: process.env,
      maxBuffer: 10 * 1024 * 1024,
    })
    if (stdout.trim()) log.info(stdout.trim())
    if (stderr.trim()) log.warn(stderr.trim())
    log.success('バックアップ完了')
  } catch (err) {
    log.error('バックアップ失敗', err)
  }

  log.info('=== バックアップ終了 ===')
}
