import fs from 'node:fs'
import path from 'node:path'
import { config } from '../config.js'

export async function sendTelegramMessage(text: string, imagePath?: string): Promise<void> {
  const { botToken, chatId } = config.notify.telegram
  if (!botToken || !chatId) {
    throw new Error('TELEGRAM_BOT_TOKEN または TELEGRAM_CHAT_ID が未設定です')
  }

  if (imagePath && fs.existsSync(imagePath)) {
    await sendPhoto({ botToken, chatId, text, imagePath })
    return
  }

  const url = `https://api.telegram.org/bot${botToken}/sendMessage`
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      disable_web_page_preview: false,
    }),
  })

  if (!response.ok) {
    const body = await response.text()
    throw new Error(`Telegram送信失敗 (${response.status}): ${body}`)
  }
}

interface SendPhotoArgs {
  botToken: string
  chatId: string
  text: string
  imagePath: string
}

async function sendPhoto({ botToken, chatId, text, imagePath }: SendPhotoArgs): Promise<void> {
  const url = `https://api.telegram.org/bot${botToken}/sendPhoto`
  const fileBuffer = await fs.promises.readFile(imagePath)
  const fileName = path.basename(imagePath)

  const form = new FormData()
  form.append('chat_id', chatId)
  form.append('caption', text)
  form.append('photo', new Blob([fileBuffer], { type: 'image/png' }), fileName)

  const response = await fetch(url, {
    method: 'POST',
    body: form,
  })

  if (!response.ok) {
    const body = await response.text()
    throw new Error(`Telegram画像送信失敗 (${response.status}): ${body}`)
  }
}
