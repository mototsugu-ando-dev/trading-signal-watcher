import type { TwitterApi } from 'twitter-api-v2'
import { getXClient } from './client.js'
import {
  listAccounts,
  updateLastTweetId,
  updateUserId,
  type FetchStateRow,
} from '../db/repositories/fetch-state.js'
import { ingestTweet } from '../db/repositories/tweets.js'
import { config } from '../config.js'
import { log } from '../logger.js'

const userIdMemoryCache = new Map<string, string>()

export interface ScrapeResult {
  accountsProcessed: number
  newTweets: number
  skippedExisting: number
  errors: Array<{ handle: string; error: string }>
  tweets: FetchedTweet[]
}

export interface FetchedTweet {
  tweetId: string
  authorHandle: string
  text: string
  postedAt: string
}

export async function runScrape(): Promise<ScrapeResult> {
  const client = getXClient()
  const accounts = await listAccounts(true)

  if (accounts.length === 0) {
    log.warn('有効な監視アカウントがありません。`npm run cli -- accounts add @handle` で追加してください')
    return { accountsProcessed: 0, newTweets: 0, skippedExisting: 0, errors: [], tweets: [] }
  }

  log.info(
    `スクレイプ開始: ${accounts.length} アカウント × 最大 ${config.scrape.maxTweetsPerAccount} 件 / 過去 ${config.scrape.hoursWindow}h`,
  )

  const cutoff = new Date(Date.now() - config.scrape.hoursWindow * 3600 * 1000)
  const result: ScrapeResult = {
    accountsProcessed: 0,
    newTweets: 0,
    skippedExisting: 0,
    errors: [],
    tweets: [],
  }

  const fetchedAll: FetchedTweet[] = []

  for (const account of accounts) {
    try {
      const fetched = await scrapeOneAccount(client, account, cutoff)
      result.accountsProcessed++
      result.newTweets += fetched.newCount
      result.skippedExisting += fetched.skippedExisting
      fetchedAll.push(...fetched.tweets)
      log.info(
        `  ${account.account}: 新規 ${fetched.newCount} / 既存 ${fetched.skippedExisting} / 取得 ${fetched.fetched}`,
      )
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      result.errors.push({ handle: account.account, error: message })
      log.error(`  ${account.account}: ${message}`)
    }
  }

  log.success(
    `スクレイプ完了: 新規 ${result.newTweets} / 既存 ${result.skippedExisting} / エラー ${result.errors.length}`,
  )

  result.tweets = fetchedAll
  return result
}

interface ScrapeOneResult {
  fetched: number
  newCount: number
  skippedExisting: number
  tweets: FetchedTweet[]
}

async function scrapeOneAccount(
  client: TwitterApi,
  account: FetchStateRow,
  cutoff: Date,
): Promise<ScrapeOneResult> {
  const userId = await resolveUserId(client, account)
  if (!userId) {
    throw new Error(`userId が解決できません: ${account.account}`)
  }

  const opts: Parameters<typeof client.v2.userTimeline>[1] = {
    max_results: config.scrape.maxTweetsPerAccount,
    exclude: ['replies', 'retweets'],
    'tweet.fields': ['created_at', 'text', 'id', 'public_metrics'],
  }
  if (account.lastTweetId) {
    opts.since_id = account.lastTweetId
  }

  const timeline = await client.v2.userTimeline(userId, opts)
  const tweets = timeline.data?.data ?? []

  let newCount = 0
  let skippedExisting = 0
  const fetched: FetchedTweet[] = []

  for (const t of tweets) {
    const postedAt = t.created_at ? new Date(t.created_at) : null
    if (postedAt && postedAt < cutoff) continue

    const handle = account.account.startsWith('@') ? account.account : `@${account.account}`

    const { isNew } = await ingestTweet({
      id: t.id,
      authorHandle: handle,
      authorUserId: userId,
      text: t.text,
      postedAt: postedAt ? postedAt.toISOString() : new Date().toISOString(),
      likeCount: t.public_metrics?.like_count ?? 0,
      retweetCount: t.public_metrics?.retweet_count ?? 0,
      replyCount: t.public_metrics?.reply_count ?? 0,
      rawJson: JSON.stringify(t),
    })

    if (isNew) {
      newCount++
      fetched.push({
        tweetId: t.id,
        authorHandle: handle,
        text: t.text,
        postedAt: postedAt ? postedAt.toISOString() : new Date().toISOString(),
      })
    } else {
      skippedExisting++
    }
  }

  // タイムラインは降順（最新→古い）。先頭が最新ID
  const newestId = tweets[0]?.id
  if (newestId) {
    await updateLastTweetId(account.account, newestId)
  }

  return { fetched: tweets.length, newCount, skippedExisting, tweets: fetched }
}

async function resolveUserId(
  client: TwitterApi,
  account: FetchStateRow,
): Promise<string | null> {
  // 1. メモリキャッシュ
  const memCached = userIdMemoryCache.get(account.account)
  if (memCached) return memCached

  // 2. DBキャッシュ
  if (account.userId) {
    userIdMemoryCache.set(account.account, account.userId)
    return account.userId
  }

  // 3. X API（初回のみ）
  const handle = account.account.startsWith('@')
    ? account.account.slice(1)
    : account.account
  const user = await client.v2.userByUsername(handle)
  const id = user.data?.id

  if (id) {
    userIdMemoryCache.set(account.account, id)
    await updateUserId(account.account, id)
  }

  return id ?? null
}
