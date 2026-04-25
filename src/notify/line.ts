import { config } from '../config.js'

const MAX_LINE_MESSAGE = 5000

export async function sendLineMessage(text: string): Promise<void> {
  const { channelAccessToken, targetId } = config.notify.line
  if (!channelAccessToken || !targetId) {
    throw new Error('LINE_CHANNEL_ACCESS_TOKEN または LINE_TARGET_ID が未設定です')
  }

  const chunks: string[] = []
  for (let i = 0; i < text.length; i += MAX_LINE_MESSAGE) {
    chunks.push(text.slice(i, i + MAX_LINE_MESSAGE))
  }

  for (const chunk of chunks) {
    const response = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${channelAccessToken}`,
      },
      body: JSON.stringify({
        to: targetId,
        messages: [{ type: 'text', text: chunk }],
      }),
    })

    if (!response.ok) {
      const body = await response.text()
      throw new Error(`LINE送信失敗 (${response.status}): ${body}`)
    }
  }
}
