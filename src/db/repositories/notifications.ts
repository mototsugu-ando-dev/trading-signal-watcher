import { getDb, saveDb } from '../connection.js'

export type NotifyStatus = 'SENT' | 'FAILED' | 'RETRYING'

export interface NotificationRow {
  id?: number
  evaluationId: number
  channel: string
  payload: string
  status: NotifyStatus
  sentAt?: string
  errorMessage?: string
}

export async function isAlreadyNotified(evaluationId: number): Promise<boolean> {
  const db = await getDb()
  const result = db.exec(
    `SELECT 1 FROM notifications WHERE evaluation_id = ? AND status = 'SENT'`,
    [evaluationId],
  )
  return result.length > 0 && (result[0]?.values.length ?? 0) > 0
}

export async function recordNotification(n: NotificationRow): Promise<number> {
  const db = await getDb()

  db.run(
    `INSERT OR REPLACE INTO notifications
      (evaluation_id, channel, payload, status, sent_at, error_message)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      n.evaluationId,
      n.channel,
      n.payload,
      n.status,
      n.sentAt ?? (n.status === 'SENT' ? new Date().toISOString() : null),
      n.errorMessage ?? null,
    ],
  )

  const result = db.exec(`SELECT last_insert_rowid()`)
  const newId = Number(result[0]?.values[0]?.[0])

  await saveDb()
  return newId
}
