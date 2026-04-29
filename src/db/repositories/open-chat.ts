import { getDb, saveDb } from '../connection.js'

export type OpenChatCategory = 'PRE_ENTRY' | 'ENTRY' | 'RESULT' | 'OTHER'

export interface OpenChatLogRow {
  id?: number
  sourceMessageId: string
  sourceChat?: string
  senderName?: string
  postedAt?: string
  receivedAt?: string
  category: OpenChatCategory
  rawText: string
  parsedJson?: string
  linkedSignalId?: number
}

export interface InsertOpenChatResult {
  isNew: boolean
  id?: number
}

export async function insertOpenChatLog(row: OpenChatLogRow): Promise<InsertOpenChatResult> {
  const db = await getDb()

  const exists = db.exec(
    `SELECT id FROM open_chat_log WHERE source_message_id = ?`,
    [row.sourceMessageId],
  )
  if (exists.length > 0 && exists[0]?.values.length) {
    return { isNew: false, id: Number(exists[0].values[0]?.[0]) }
  }

  db.run(
    `INSERT INTO open_chat_log
      (source_message_id, source_chat, sender_name, posted_at, category, raw_text, parsed_json, linked_signal_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.sourceMessageId,
      row.sourceChat ?? null,
      row.senderName ?? null,
      row.postedAt ?? null,
      row.category,
      row.rawText,
      row.parsedJson ?? null,
      row.linkedSignalId ?? null,
    ],
  )

  const result = db.exec(`SELECT last_insert_rowid()`)
  const newId = Number(result[0]?.values[0]?.[0])

  await saveDb()
  return { isNew: true, id: newId }
}

export async function listRecentOpenChatLogs(
  options: { limit?: number; category?: OpenChatCategory } = {},
): Promise<OpenChatLogRow[]> {
  const limit = options.limit ?? 50
  const db = await getDb()

  let sql = `SELECT id, source_message_id, source_chat, sender_name, posted_at, received_at,
                    category, raw_text, parsed_json, linked_signal_id
             FROM open_chat_log`
  const params: Array<string | number> = []
  if (options.category) {
    sql += ` WHERE category = ?`
    params.push(options.category)
  }
  sql += ` ORDER BY id DESC LIMIT ?`
  params.push(limit)

  const result = db.exec(sql, params)
  if (result.length === 0) return []
  const rows = result[0]?.values ?? []

  return rows.map((row) => ({
    id: Number(row[0]),
    sourceMessageId: String(row[1]),
    sourceChat: row[2] ? String(row[2]) : undefined,
    senderName: row[3] ? String(row[3]) : undefined,
    postedAt: row[4] ? String(row[4]) : undefined,
    receivedAt: row[5] ? String(row[5]) : undefined,
    category: String(row[6]) as OpenChatCategory,
    rawText: String(row[7]),
    parsedJson: row[8] ? String(row[8]) : undefined,
    linkedSignalId: row[9] !== null ? Number(row[9]) : undefined,
  }))
}

export async function linkSignalToOpenChat(openChatLogId: number, signalId: number): Promise<void> {
  const db = await getDb()
  db.run(
    `UPDATE open_chat_log SET linked_signal_id = ? WHERE id = ?`,
    [signalId, openChatLogId],
  )
  await saveDb()
}

export interface OpenChatSenderSummary {
  senderName: string
  preEntryCount: number
  entryCount: number
  resultCount: number
}

export async function listOpenChatSenders(): Promise<OpenChatSenderSummary[]> {
  const db = await getDb()
  const result = db.exec(`
    SELECT sender_name,
           SUM(CASE WHEN category = 'PRE_ENTRY' THEN 1 ELSE 0 END) AS pre_entry,
           SUM(CASE WHEN category = 'ENTRY' THEN 1 ELSE 0 END) AS entry,
           SUM(CASE WHEN category = 'RESULT' THEN 1 ELSE 0 END) AS result
    FROM open_chat_log
    WHERE sender_name IS NOT NULL
    GROUP BY sender_name
    ORDER BY entry DESC
  `)

  if (result.length === 0) return []
  const rows = result[0]?.values ?? []

  return rows.map((row) => ({
    senderName: String(row[0]),
    preEntryCount: Number(row[1] ?? 0),
    entryCount: Number(row[2] ?? 0),
    resultCount: Number(row[3] ?? 0),
  }))
}
