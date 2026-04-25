import { promises as fs } from 'node:fs'
import path from 'node:path'
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js'
import { config } from '../config.js'
import { log } from '../logger.js'

let SQL: SqlJsStatic | null = null
let db: Database | null = null
let dbAbsPath = ''

async function loadSqlJs(): Promise<SqlJsStatic> {
  if (SQL) return SQL
  SQL = await initSqlJs({
    locateFile: (file) =>
      path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', file),
  })
  return SQL
}

export async function getDb(): Promise<Database> {
  if (db) return db

  const sql = await loadSqlJs()
  dbAbsPath = path.resolve(process.cwd(), config.db.path)
  await fs.mkdir(path.dirname(dbAbsPath), { recursive: true })

  try {
    const buffer = await fs.readFile(dbAbsPath)
    db = new sql.Database(new Uint8Array(buffer))
    log.debug(`DB読み込み: ${dbAbsPath}`)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      db = new sql.Database()
      log.info(`DB新規作成: ${dbAbsPath}`)
    } else {
      throw err
    }
  }

  return db
}

export async function saveDb(): Promise<void> {
  if (!db) return
  const data = db.export()
  await fs.writeFile(dbAbsPath, Buffer.from(data))
  log.debug(`DB保存: ${dbAbsPath}`)
}

export async function closeDb(): Promise<void> {
  if (!db) return
  await saveDb()
  db.close()
  db = null
}
