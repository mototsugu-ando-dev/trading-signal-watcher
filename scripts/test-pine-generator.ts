import { generatePineScript } from '../src/tradingview/pine-generator.js'
import type { ZoneData } from '../src/zones/extractor.js'

const zones: ZoneData = {
  pair: 'XAUUSD',
  buyZone: [3280, 3295],
  sellZones: [[3350, 3360], [3400, 3410]],
  tp: [3320, 3340],
  sl: 3270,
}

console.log('=== Pine Script 生成テスト ===\n')
console.log(generatePineScript(zones))
