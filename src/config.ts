import 'dotenv/config'

export type NotifyChannel = 'LINE' | 'TELEGRAM'

interface Config {
  twitter: {
    apiKey: string
    apiSecret: string
    accessToken: string
    accessSecret: string
  }
  notify: {
    channel: NotifyChannel
    telegram: {
      botToken: string
      chatId: string
    }
    line: {
      channelSecret: string
      channelAccessToken: string
      targetId: string
    }
  }
  anthropic: {
    enabled: boolean
    apiKey: string
    model: string
    dailyLimitUsd: number
    timeoutMs: number
  }
  scrape: {
    cron: string
    maxTweetsPerAccount: number
    hoursWindow: number
  }
  backup: {
    enabled: boolean
    cron: string
  }
  tradingview: {
    snapshotEnabled: boolean
  }
  api: {
    enabled: boolean
    host: string
    port: number
    token: string
  }
  logging: {
    level: 'debug' | 'info' | 'warn' | 'error'
  }
  db: {
    path: string
  }
  thresholds: {
    notify: number
    review: number
  }
}

function required(key: string): string {
  const value = process.env[key]
  if (!value) {
    throw new Error(`環境変数 ${key} が未設定です（.envを確認してください）`)
  }
  return value
}

function optional(key: string, fallback: string): string {
  return process.env[key] ?? fallback
}

function loadConfig(): Config {
  const channel = (optional('NOTIFY_CHANNEL', 'TELEGRAM').toUpperCase()) as NotifyChannel
  if (channel !== 'LINE' && channel !== 'TELEGRAM') {
    throw new Error(`NOTIFY_CHANNEL は LINE か TELEGRAM のみ指定可（実際: ${channel}）`)
  }

  return {
    twitter: {
      apiKey: required('TWITTER_API_KEY'),
      apiSecret: required('TWITTER_API_SECRET'),
      accessToken: required('TWITTER_ACCESS_TOKEN'),
      accessSecret: required('TWITTER_ACCESS_SECRET'),
    },
    notify: {
      channel,
      telegram: {
        botToken: optional('TELEGRAM_BOT_TOKEN', ''),
        chatId: optional('TELEGRAM_CHAT_ID', ''),
      },
      line: {
        channelSecret: optional('LINE_CHANNEL_SECRET', ''),
        channelAccessToken: optional('LINE_CHANNEL_ACCESS_TOKEN', ''),
        targetId: optional('LINE_TARGET_ID', ''),
      },
    },
    anthropic: {
      enabled: optional('ANTHROPIC_ENABLED', 'false').toLowerCase() === 'true',
      apiKey: optional('ANTHROPIC_API_KEY', ''),
      model: optional('ANTHROPIC_MODEL', 'claude-haiku-4-5-20251001'),
      dailyLimitUsd: Number(optional('ANTHROPIC_DAILY_LIMIT_USD', '1.0')),
      timeoutMs: Number(optional('ANTHROPIC_TIMEOUT_MS', '15000')),
    },
    scrape: {
      cron: optional('SCRAPE_CRON', '*/15 * * * *'),
      maxTweetsPerAccount: Number(optional('MAX_TWEETS_PER_ACCOUNT', '10')),
      hoursWindow: Number(optional('HOURS_WINDOW', '24')),
    },
    backup: {
      enabled: optional('BACKUP_ENABLED', 'true').toLowerCase() === 'true',
      cron: optional('BACKUP_CRON', '0 3 * * *'),
    },
    tradingview: {
      snapshotEnabled: optional('TV_SNAPSHOT_ENABLED', 'true').toLowerCase() === 'true',
    },
    api: (() => {
      const enabled = optional('API_ENABLED', 'true').toLowerCase() === 'true'
      const token = optional('API_TOKEN', '').trim()
      if (enabled && token.length < 16) {
        throw new Error(
          'API_ENABLED=true の場合は API_TOKEN を16文字以上で設定してください（MT5 EA との認証共有用）',
        )
      }
      return {
        enabled,
        host: optional('API_HOST', '127.0.0.1'),
        port: Number(optional('API_PORT', '3000')),
        token,
      }
    })(),
    logging: {
      level: optional('LOG_LEVEL', 'info') as Config['logging']['level'],
    },
    db: {
      path: optional('DB_PATH', 'data/db.sqlite'),
    },
    thresholds: {
      notify: Number(optional('CONFIDENCE_NOTIFY_THRESHOLD', '0.7')),
      review: Number(optional('CONFIDENCE_REVIEW_THRESHOLD', '0.4')),
    },
  }
}

export const config = loadConfig()
