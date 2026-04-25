import { getDb, saveDb } from '../connection.js'

export interface FetchStateRow {
  account: string
  userId?: string
  lastTweetId?: string
  lastFetchedAt?: string
  enabled: boolean
}

export async function listAccounts(onlyEnabled = true): Promise<FetchStateRow[]> {
  const db = await getDb()
  const sql = onlyEnabled
    ? `SELECT account, user_id, last_tweet_id, last_fetched_at, enabled
       FROM fetch_state WHERE enabled = 1 ORDER BY account`
    : `SELECT account, user_id, last_tweet_id, last_fetched_at, enabled
       FROM fetch_state ORDER BY account`

  const result = db.exec(sql)
  if (result.length === 0) return []
  const rows = result[0]?.values ?? []

  return rows.map((row) => ({
    account: String(row[0]),
    userId: row[1] ? String(row[1]) : undefined,
    lastTweetId: row[2] ? String(row[2]) : undefined,
    lastFetchedAt: row[3] ? String(row[3]) : undefined,
    enabled: Number(row[4] ?? 0) === 1,
  }))
}

export async function upsertAccount(account: string, enabled = true): Promise<void> {
  const db = await getDb()
  db.run(
    `INSERT INTO fetch_state (account, enabled)
     VALUES (?, ?)
     ON CONFLICT(account) DO UPDATE SET enabled = excluded.enabled`,
    [account, enabled ? 1 : 0],
  )
  await saveDb()
}

export async function updateUserId(account: string, userId: string): Promise<void> {
  const db = await getDb()
  db.run(
    `UPDATE fetch_state SET user_id = ? WHERE account = ?`,
    [userId, account],
  )
  await saveDb()
}

export async function updateLastTweetId(account: string, tweetId: string): Promise<void> {
  const db = await getDb()
  db.run(
    `UPDATE fetch_state
     SET last_tweet_id = ?, last_fetched_at = datetime('now')
     WHERE account = ?`,
    [tweetId, account],
  )
  await saveDb()
}

export async function setEnabled(account: string, enabled: boolean): Promise<void> {
  const db = await getDb()
  db.run(
    `UPDATE fetch_state SET enabled = ? WHERE account = ?`,
    [enabled ? 1 : 0, account],
  )
  await saveDb()
}
