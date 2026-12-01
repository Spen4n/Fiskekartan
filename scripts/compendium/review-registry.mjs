import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

// These positive numbers reproduce a clean seed for the offline viewer. Real
// pin links and the public catalogue always use the database's own primary keys.
export async function readSeedRegister(root) {
  const migrations = resolve(root, 'supabase/migrations')
  const [seed, b1] = await Promise.all([
    readFile(resolve(migrations, '20261119005326_species_seed.sql'), 'utf8'),
    readFile(resolve(migrations, '20261130030000_compendium_publications.sql'), 'utf8'),
  ])
  const rows = new Map()
  for (const [, slug, scientificName] of seed.matchAll(/^\s*\('([^']+)', '([^']+)', '[^']+', '[^']+', 'approved'\)/gm))
    rows.set(slug, { id: rows.size + 1, scientificName, aliases: [], taxonKey: null })
  for (const [, slug, lang, name] of seed.matchAll(/^\s*\('([^']+)', '([^']+)', '([^']+)'\)/gm))
    rows.get(slug)?.aliases.push({ lang, name })
  for (const [, slug, scientificName, key] of b1.matchAll(/^\s*\('([^']+)', '([^']+)', '(\d+)'\)/gm)) {
    const row = rows.get(slug)
    if (!row || row.scientificName !== scientificName) throw new Error('B1 seed identity mismatch: ' + slug)
    row.taxonKey = key
  }
  if (rows.size !== 27 || [...rows.values()].some((row) => !row.taxonKey))
    throw new Error('Incomplete B1 seed register')
  return rows
}

export function reviewIdentity(profile, register) {
  const seed = register.get(profile.slug)
  const gbif = profile.taxon?.authority === 'gbif' ? profile.taxon.key : null
  if (seed) {
    if (profile.scientificName !== seed.scientificName || gbif !== seed.taxonKey)
      throw new Error('Profile disagrees with seed identity: ' + profile.slug)
    return seed
  }
  if (!gbif || !/^[1-9]\d*$/.test(gbif) || !Number.isSafeInteger(Number(gbif)))
    throw new Error('Local candidate needs an exact GBIF identity: ' + profile.slug)
  for (const row of register.values()) {
    if (row.scientificName.toLowerCase() === profile.scientificName.toLowerCase() || row.taxonKey === gbif)
      throw new Error('Candidate duplicates a seed identity: ' + profile.slug)
  }
  // Separate namespace, stable across sorting, renaming a display name and
  // selecting a subset. This number never goes to the public API or pin tables.
  return { id: -Number(gbif), aliases: [] }
}
