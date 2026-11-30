import { parseArgs } from 'node:util'
import { resolve } from 'node:path'
import postgres from 'postgres'
import { loadCatalog } from './catalog.mjs'
import { importCatalog } from './publication.mjs'

const usage =
  'npm run compendium:import -- [--check | --dry-run | --apply] [--input compendium] [--public-dir public]'
async function main() {
  const { values } = parseArgs({
    options: {
      check: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      apply: { type: 'boolean' },
      help: { type: 'boolean' },
      input: { type: 'string', default: 'compendium' },
      'public-dir': { type: 'string', default: 'public' }
    }
  })
  if (values.help) {
    console.log(usage)
    return
  }
  if ([values.check, values['dry-run'], values.apply].filter(Boolean).length > 1) throw new Error(usage)
  const entries = await loadCatalog(resolve(values.input))
  const connection = process.env.COMPENDIUM_DATABASE_URL
  if (values.check || (!connection && !values['dry-run'] && !values.apply)) {
    for (const { data } of entries) console.log(data.slug + ' · ' + data.status)
    console.log('Validated locally. No database comparison or publication.')
    return
  }
  if (!connection)
    throw new Error(
      'Set COMPENDIUM_DATABASE_URL for a database comparison or publication. Use --check for offline validation.'
    )
  let url
  try {
    url = new URL(connection)
  } catch {
    throw new Error('Invalid COMPENDIUM_DATABASE_URL')
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol))
    throw new Error('Expected a PostgreSQL connection URL')
  const sql = postgres(connection, { max: 1, connect_timeout: 6, onnotice: () => {} })
  try {
    const rows = await importCatalog(sql, entries, {
      apply: !!values.apply,
      publicDir: resolve(values['public-dir'])
    })
    for (const r of rows)
      console.log(r.slug + ' · ' + r.action + (r.speciesId === null ? '' : ' · species_id ' + r.speciesId))
    const changed = rows.filter((r) => ['new', 'update'].includes(r.action)).length
    console.log((values.apply ? 'Committed profiles: ' : 'Dry run. Profiles that would change: ') + changed)
  } finally {
    await sql.end({ timeout: 3 })
  }
}
main().catch((error) => {
  console.error('Compendium import failed:', error.message)
  process.exitCode = 1
})
