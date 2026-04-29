import { classifyOpenChatMessage } from '../src/openchat/classifier.js'
import { log } from '../src/logger.js'

interface TestCase {
  name: string
  input: string
  expected: { category: string; symbol?: string; direction?: string }
}

const cases: TestCase[] = [
  {
    name: '日本語 ENTRY ヘッダ',
    input: 'XAUUSD ショート！！\nエントリー：4792',
    expected: { category: 'ENTRY', symbol: 'XAUUSD', direction: 'SHORT' },
  },
  {
    name: '日本語 SL/TP まとめ',
    input: 'SL：4798\nTP①：4789\nTP②：4786\nTP③：4782',
    expected: { category: 'ENTRY' },
  },
  {
    name: 'PRE_ENTRY Ready Buy',
    input: 'Ready~~~Buy',
    expected: { category: 'PRE_ENTRY' },
  },
  {
    name: 'ENTRY GO!!!',
    input: 'GO!!!4673',
    expected: { category: 'ENTRY' },
  },
  {
    name: 'ENTRY ゴールドロング+詳細',
    input: 'ゴールドロング\n4673~4668\nSL4673 M1実体ブレイク\nTP4678\nTP4683\nTPopen',
    expected: { category: 'ENTRY', symbol: 'XAUUSD', direction: 'LONG' },
  },
  {
    name: 'ENTRY ゴールドショート',
    input: 'ゴールドショート\n4695~4700\nSL4705\nTP4790\nTP4785\nTPopen',
    expected: { category: 'ENTRY', symbol: 'XAUUSD', direction: 'SHORT' },
  },
  {
    name: 'RESULT TP1達成',
    input: 'TP1達成！+15pips',
    expected: { category: 'RESULT' },
  },
  {
    name: 'RESULT SL hit',
    input: 'SLに引っかかりました。-10pips',
    expected: { category: 'RESULT' },
  },
  {
    name: 'OTHER 雑談',
    input: 'おはようございます！',
    expected: { category: 'OTHER' },
  },
]

let pass = 0
let fail = 0

for (const c of cases) {
  const result = classifyOpenChatMessage(c.input)
  const ok =
    result.category === c.expected.category &&
    (c.expected.symbol === undefined || result.parsed.symbol === c.expected.symbol) &&
    (c.expected.direction === undefined || result.parsed.direction === c.expected.direction)

  if (ok) {
    pass++
    log.success(`PASS: ${c.name}`)
  } else {
    fail++
    log.error(`FAIL: ${c.name}`)
    console.log(`  expected: ${JSON.stringify(c.expected)}`)
    console.log(`  actual:   category=${result.category} parsed=${JSON.stringify(result.parsed)}`)
  }
}

console.log('')
console.log(`合計: ${pass}件成功 / ${fail}件失敗`)
process.exit(fail > 0 ? 1 : 0)
