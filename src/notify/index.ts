import { config } from '../config.js'
import { sendLineMessage } from './line.js'
import { sendTelegramMessage } from './telegram.js'
import { recordNotification, isAlreadyNotified } from '../db/repositories/notifications.js'
import { log } from '../logger.js'

export interface NotifyArgs {
  evaluationId: number
  text: string
  imagePath?: string
}

export async function notify({ evaluationId, text, imagePath }: NotifyArgs): Promise<void> {
  if (await isAlreadyNotified(evaluationId)) {
    log.debug(`evaluation ${evaluationId} は通知済み — スキップ`)
    return
  }

  try {
    if (config.notify.channel === 'TELEGRAM') {
      await sendTelegramMessage(text, imagePath)
    } else {
      await sendLineMessage(text)
    }

    await recordNotification({
      evaluationId,
      channel: config.notify.channel,
      payload: text,
      status: 'SENT',
      sentAt: new Date().toISOString(),
    })

    log.success(`通知送信 [${config.notify.channel}] evaluation=${evaluationId}`)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    log.error(`通知失敗 [${config.notify.channel}] evaluation=${evaluationId}: ${message}`)

    await recordNotification({
      evaluationId,
      channel: config.notify.channel,
      payload: text,
      status: 'FAILED',
      errorMessage: message,
    })

    throw err
  }
}
