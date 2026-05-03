import { writeFile, mkdir } from 'fs/promises'
import { join } from 'path'
import type { ZoneData } from '../zones/extractor.js'

export function generatePineScript(zones: ZoneData): string {
  const lines: string[] = [
    '//@version=6',
    `indicator("AI ZONE - ${zones.pair}", overlay=true)`,
    '',
  ]

  if (zones.buyZone) {
    lines.push(`buy_low = input.float(${zones.buyZone[0]}, "Buy Zone Low")`)
    lines.push(`buy_high = input.float(${zones.buyZone[1]}, "Buy Zone High")`)
    lines.push('')
  }

  if (zones.sellZones) {
    zones.sellZones.forEach((zone, i) => {
      const n = i + 1
      lines.push(`sell${n}_low = input.float(${zone[0]}, "Sell Zone ${n} Low")`)
      lines.push(`sell${n}_high = input.float(${zone[1]}, "Sell Zone ${n} High")`)
    })
    lines.push('')
  }

  if (zones.tp) {
    lines.push(`tp1 = input.float(${zones.tp[0]}, "TP1")`)
    lines.push(`tp2 = input.float(${zones.tp[1]}, "TP2")`)
    lines.push('')
  }

  if (zones.sl !== null) {
    lines.push(`sl = input.float(${zones.sl}, "SL")`)
    lines.push('')
  }

  lines.push('// ▼ 描画')

  if (zones.buyZone) {
    lines.push('box.new(bar_index - 100, bar_index + 100, buy_high, buy_low, bgcolor = color.new(color.green, 85))')
  }

  if (zones.sellZones) {
    zones.sellZones.forEach((_zone, i) => {
      const n = i + 1
      lines.push(`box.new(bar_index - 100, bar_index + 100, sell${n}_high, sell${n}_low, bgcolor = color.new(color.red, 85))`)
    })
  }

  if (zones.tp) {
    lines.push('line.new(bar_index - 100, tp1, bar_index + 100, tp1, color = color.blue)')
    lines.push('line.new(bar_index - 100, tp2, bar_index + 100, tp2, color = color.blue)')
  }

  if (zones.sl !== null) {
    lines.push('line.new(bar_index - 100, sl, bar_index + 100, sl, color = color.orange)')
  }

  return lines.join('\n')
}

export async function savePineScript(zones: ZoneData, label: string): Promise<string> {
  const outputDir = join(process.cwd(), 'output', 'pine')
  await mkdir(outputDir, { recursive: true })

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const filename = `${zones.pair}_${label}_${timestamp}.pine`
  const filepath = join(outputDir, filename)

  const script = generatePineScript(zones)
  await writeFile(filepath, script, 'utf-8')

  return filepath
}
