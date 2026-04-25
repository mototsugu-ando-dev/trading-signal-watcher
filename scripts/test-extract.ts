import { extractSignal } from '../src/signals/extractor.js'

const samples = [
  'XAU/USD ロング 2,320.50 TP 2,340.00 SL 2,305.00',
  'GOLD ショート エントリー 2,280 TP: 2,260 SL: 2,295',
  'BTC/USDT LONG @ 65000 TP 67500 SL 63500',
  'USD/JPY 買い 152.30 利確 153.00 損切 151.80',
  'おはようございます。今日も頑張ろう。',
  'XAU/USD 来週も注目',
  'EUR/USD ショート 1.0820 TP1.0760 SL1.0855',
]

for (const text of samples) {
  console.log('---')
  console.log('IN:', text)
  const result = extractSignal(text)
  console.log('OUT:', result ?? '(no match)')
}
