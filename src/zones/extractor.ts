export interface ZoneData {
  pair: string
  buyZone: [number, number] | null
  sellZones: Array<[number, number]> | null
  tp: [number, number] | null
  sl: number | null
}

export interface RawZoneJson {
  buy_zone?: unknown
  sell_zones?: unknown
  tp?: unknown
  sl?: unknown
}

export function parseZoneJson(raw: RawZoneJson, pair: string): ZoneData {
  return {
    pair,
    buyZone: parseRange(raw.buy_zone),
    sellZones: parseRangeArray(raw.sell_zones),
    tp: parseRange(raw.tp),
    sl: typeof raw.sl === 'number' ? raw.sl : null,
  }
}

function parseRange(val: unknown): [number, number] | null {
  if (!Array.isArray(val) || val.length < 2) return null
  const [a, b] = val
  if (typeof a !== 'number' || typeof b !== 'number') return null
  return [a, b]
}

function parseRangeArray(val: unknown): Array<[number, number]> | null {
  if (!Array.isArray(val) || val.length === 0) return null
  const ranges = val.map(parseRange).filter((r): r is [number, number] => r !== null)
  return ranges.length > 0 ? ranges : null
}

export const ZONE_EXTRACTION_PROMPT = `あなたはプロのFXトレーダー兼データ解析AIです。
与えられた文章からトレードに関する情報を正確に抽出し、構造化してください。

【目的】
・Buy Zone（押し目買いエリア）
・Sell Zone（戻り売りエリア）
・TP（利確）
・SL（損切り）

【ルール】
・数値のみ抽出（推測禁止）
・範囲は配列に変換（例：4518~4529 → [4518,4529]）
・曖昧なら null
・JSONのみ出力

【出力形式】
{
  "buy_zone": [数値, 数値] または null,
  "sell_zones": [[数値, 数値], [数値, 数値]] または null,
  "tp": [数値, 数値] または null,
  "sl": 数値 または null
}`
