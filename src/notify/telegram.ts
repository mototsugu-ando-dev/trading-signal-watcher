import { config } from '../config.js'

export async function sendTelegramMessage(text: string): Promise<void> {
  const { botToken, chatId } = config.notify.telegram
  if (!botToken || !chatId) {
    throw new Error('TELEGRAM_BOT_TOKEN または TELEGRAM_CHAT_ID が未設定です')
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
