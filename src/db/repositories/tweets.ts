import { getDb, saveDb } from '../connection.js'

export interface TweetRow {
  id: string
  authorHandle: string
  authorUserId?: string
  text: string
  postedAt: string
  fetchedAt?: string
  likeCount?: number
  retweetCount?: number
  replyCount?: number
  rawJson?: string
}

export interface IngestResult {
  isNew: boolean
}

export async function ingestTweet(tweet: TweetRow): Promise<IngestResult> {
  const db = await getDb()

  const exists = db.exec(
    `SELECT id FROM tweets WHERE id = ?`,
    [tweet.id],
  )

  if (exists.length > 0 && exists[0]?.values.length) {
    return { isNew: false }
  }

  db.run(
    `INSERT OR IGNORE INTO tweets
      (id, author_handle, author_user_id, text, posted_at, like_count, retweet_count, reply_count, raw_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      tweet.id,
      tweet.authorHandle,
      tweet.authorUserId ?? null,
      tweet.text,
      tweet.postedAt,
      tweet.likeCount ?? 0,
      tweet.retweetCount ?? 0,
      tweet.replyCount ?? 0,
      tweet.rawJson ?? null,
    ],
  )

  await saveDb()
  return { isNew: true }
}

export async function listRecentTweets(limit = 50): Promise<TweetRow[]> {
  const db = await getDb()
  const result = db.exec(
    `SELECT id, author_handle, author_user_id, text, posted_at, fetched_at,
            like_count, retweet_count, reply_count
     FROM tweets
     ORDER BY posted_at DESC
     LIMIT ?`,
    [limit],
  )

  if (result.length === 0) return []
  const rows = result[0]?.values ?? []

  return rows.map((row) => ({
    id: String(row[0]),
    authorHandle: String(row[1]),
    authorUserId: row[2] ? String(row[2]) : undefined,
    text: String(row[3]),
    postedAt: String(row[4]),
    fetchedAt: row[5] ? String(row[5]) : undefined,
    likeCount: Number(row[6] ?? 0),
    retweetCount: Number(row[7] ?? 0),
    replyCount: Number(row[8] ?? 0),
  }))
}
