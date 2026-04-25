import { config } from './config.js'

type Level = 'debug' | 'info' | 'warn' | 'error'

const LEVEL_PRIORITY: Record<Level, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
}

function shouldLog(level: Level): boolean {
  return LEVEL_PRIORITY[level] >= LEVEL_PRIORITY[config.logging.level]
}

function format(level: Level, message: string, meta?: unknown): string {
  const ts = new Date().toISOString()
  const metaPart = meta !== undefined ? ` ${JSON.stringify(meta)}` : ''
  return `[${ts}] [${level.toUpperCase()}] ${message}${metaPart}`
}

export const log = {
  debug(message: string, meta?: unknown): void {
    if (shouldLog('debug')) console.log(format('debug', message, meta))
  },
  info(message: string, meta?: unknown): void {
    if (shouldLog('info')) console.log(format('info', message, meta))
  },
  warn(message: string, meta?: unknown): void {
    if (shouldLog('warn')) console.warn(format('warn', message, meta))
  },
  error(message: string, meta?: unknown): void {
    if (shouldLog('error')) console.error(format('error', message, meta))
  },
  success(message: string, meta?: unknown): void {
    if (shouldLog('info')) console.log(format('info', `✓ ${message}`, meta))
  },
}
