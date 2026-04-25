import { migrate } from './schema.js'
import { closeDb } from './connection.js'

async function main(): Promise<void> {
  await migrate()
  await closeDb()
}

main().catch((err) => {
  console.error('migration failed:', err)
  process.exit(1)
})
