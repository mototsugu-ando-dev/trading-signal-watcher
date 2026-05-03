import { getDb, saveDb } from '../connection.js'
import type { ZoneData } from '../../zones/extractor.js'

export interface ZoneAnalysis {
  id: number
  tweetId: string | null
  source: string
  pair: string
  buyZone: [number, number] | null
  sellZones: Array<[number, number]> | null
  tp: [number, number] | null
  sl: number | null
  pineScriptPath: string | null
  analyzedAt: string
}

export interface InsertZoneAnalysisParams {
  tweetId?: string
  source: 'x' | 'openchat' | 'manual'
  zones: ZoneData
  pineScriptPath?: string
}

export async function insertZoneAnalysis(params: InsertZoneAnalysisParams): Promise<number> {
  const db = await getDb()
  const { tweetId, source, zones, pineScriptPath } = params

  db.run(
    `INSERT INTO zone_analyses
      (tweet_id, source, pair, buy_zone_json, sell_zones_json, tp_json, sl, pine_script_path)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      tweetId ?? null,
      source,
      zones.pair,
      zones.buyZone ? JSON.stringify(zones.buyZone) : null,
      zones.sellZones ? JSON.stringify(zones.sellZones) : null,
      zones.tp ? JSON.stringify(zones.tp) : null,
      zones.sl ?? null,
      pineScriptPath ?? null,
    ],
  )

  await saveDb()

  const result = db.exec('SELECT last_insert_rowid() AS id')
  return Number(result[0]?.values[0]?.[0] ?? 0)
}

export async function updateZonePineScriptPath(id: number, path: string): Promise<void> {
  const db = await getDb()
  db.run(`UPDATE zone_analyses SET pine_script_path = ? WHERE id = ?`, [path, id])
  await saveDb()
}

export async function listZoneAnalyses(limit = 20): Promise<ZoneAnalysis[]> {
  const db = await getDb()
  const result = db.exec(
    `SELECT id, tweet_id, source, pair, buy_zone_json, sell_zones_json, tp_json, sl, pine_script_path, analyzed_at
     FROM zone_analyses
     ORDER BY analyzed_at DESC
     LIMIT ?`,
    [limit],
  )

  if (result.length === 0) return []

  return (result[0]?.values ?? []).map((row) => ({
    id: Number(row[0]),
    tweetId: row[1] ? String(row[1]) : null,
    source: String(row[2]),
    pair: String(row[3]),
    buyZone: row[4] ? (JSON.parse(String(row[4])) as [number, number]) : null,
    sellZones: row[5] ? (JSON.parse(String(row[5])) as Array<[number, number]>) : null,
    tp: row[6] ? (JSON.parse(String(row[6])) as [number, number]) : null,
    sl: row[7] !== null ? Number(row[7]) : null,
    pineScriptPath: row[8] ? String(row[8]) : null,
    analyzedAt: String(row[9]),
  }))
}
