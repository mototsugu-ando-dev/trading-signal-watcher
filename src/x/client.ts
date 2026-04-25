import { TwitterApi } from 'twitter-api-v2'
import { config } from '../config.js'

let client: TwitterApi | null = null

export function getXClient(): TwitterApi {
  if (client) return client
  client = new TwitterApi({
    appKey: config.twitter.apiKey,
    appSecret: config.twitter.apiSecret,
    accessToken: config.twitter.accessToken,
    accessSecret: config.twitter.accessSecret,
  })
  return client
}
