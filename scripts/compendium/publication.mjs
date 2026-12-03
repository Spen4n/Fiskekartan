import { installArtwork } from './artwork.mjs'

async function planEntry(tx, entry, apply) {
  const d = entry.data
  const rows = await tx`select s.species_id,s.slug,s.scientific_name,s.status,s.name_en,s.name_sv,
        p.revision,p.fingerprint,p.has_swedish_name,t.authority,t.taxon_key
      from public.species s left join private.compendium_publications p using(species_id)
      left join private.compendium_taxa t using(species_id)
      where s.slug=${d.slug} or lower(normalize(s.scientific_name,NFC))=lower(normalize(${d.scientificName}::text,NFC))
         or (t.authority=${d.taxon?.authority ?? null} and t.taxon_key=${d.taxon?.key ?? null})
      ${apply ? tx`for update of s` : tx``}`
  const row = rows[0]
  if (rows.length > 1 || (row && (row.slug !== d.slug || row.scientific_name !== d.scientificName)))
    throw new Error(d.slug + ': conflicting registry identity; check the slug, scientific name and taxon')
  if (
    row?.taxon_key &&
    (d.taxon || d.status !== 'draft') &&
    (row.authority !== d.taxon?.authority || row.taxon_key !== d.taxon?.key)
  )
    throw new Error(d.slug + ': existing taxon identity differs')
  let action = 'draft'
  if (d.status !== 'draft') {
    if (row && row.status !== 'approved')
      throw new Error(d.slug + ': existing registry species is not approved')
    if (
      row?.revision > d.revision ||
      (row?.revision === d.revision && row.fingerprint !== entry.fingerprint)
    )
      throw new Error(d.slug + ': stale or conflicting revision; review and use a new revision')
    action = row?.revision === d.revision ? 'unchanged' : row?.revision ? 'update' : 'new'
  }
  return { entry, row, action }
}
async function publish(tx, { entry, row }) {
  const { data: d, artwork, baits, fingerprint } = entry
  const hasSwedish = Boolean(d.names.sv || (row && row.has_swedish_name !== false))
  const nameSv = d.names.sv ?? (hasSwedish ? row.name_sv : d.names.en)
  let id = row?.species_id
  if (row) {
    await tx`update public.species set name_en=${d.names.en},name_sv=${nameSv} where species_id=${id}`
  } else {
    const [created] = await tx`insert into public.species(slug,scientific_name,name_en,name_sv,status)
       values(${d.slug},${d.scientificName},${d.names.en},${nameSv},'approved') returning species_id`
    id = created.species_id
  }
  if (d.taxon && !row?.taxon_key)
    await tx`insert into private.compendium_taxa(species_id,authority,taxon_key)
    values(${id},${d.taxon.authority},${d.taxon.key})`

  // Preserve searchable synonyms, including the prior canonical name.
  await tx`update public.species_aliases set is_preferred=false where species_id=${id} and is_preferred`
  const names = { ...d.names }
  if (hasSwedish) names.sv = nameSv
  const aliases = []
  for (const lang of new Set([...Object.keys(names), ...Object.keys(d.aliases)])) {
    const values = new Set(d.aliases[lang] ?? [])
    if (names[lang]) values.add(names[lang])
    if (row && lang === 'en') values.add(row.name_en)
    if (row && lang === 'sv' && row.has_swedish_name !== false) values.add(row.name_sv)
    for (const alias of values)
      aliases.push({
        species_id: id,
        lang,
        alias,
        is_preferred: lang !== 'en' && lang !== 'sv' && names[lang] === alias
      })
  }
  await tx`insert into public.species_aliases ${tx(aliases, 'species_id', 'lang', 'alias', 'is_preferred')}
    on conflict(species_id,lang,alias) do update set is_preferred=excluded.is_preferred`
  const fields = {
    revision: d.revision,
    fingerprint,
    has_swedish_name: hasSwedish,
    readiness: d.status,
    facts_reviewed_on: d.review.facts?.date ?? null,
    fact_review_method: d.review.facts?.method ?? null,
    art_reviewed_on: d.review.art.date,
    published_on: d.review.publication.date,
    facts: tx.json(d.facts),
    description: d.description,
    distribution_habitat: d.distributionHabitat,
    preferred_baits: tx.json(baits),
    sources: tx.json(d.sources),
    artwork: tx.json(artwork)
  }
  if (row?.revision)
    await tx`update private.compendium_publications set ${tx(fields)} where species_id=${id}`
  else await tx`insert into private.compendium_publications ${tx({ species_id: id, ...fields })}`
  await tx`delete from private.compendium_regions where species_id=${id}`
  await tx`delete from private.compendium_waters where species_id=${id}`
  await tx`insert into private.compendium_regions ${tx(d.regions.map((region) => ({ species_id: id, region })))}`
  await tx`insert into private.compendium_waters ${tx(d.waterTypes.map((water_type) => ({ species_id: id, water_type })))}`
  return id
}
export async function importCatalog(sql, entries, { apply = false, publicDir }) {
  return sql.begin(apply ? '' : 'isolation level repeatable read read only', async (tx) => {
    if (apply) await tx`select pg_advisory_xact_lock(1685021552,1)`
    const plans = []
    for (const entry of entries) plans.push(await planEntry(tx, entry, apply))
    if (apply)
      for (const plan of plans)
        if (plan.action !== 'draft') await installArtwork(plan.entry.assets, publicDir)
    const result = []
    for (const plan of plans) {
      let id = plan.row?.species_id ?? null
      if (apply && ['new', 'update'].includes(plan.action)) id = await publish(tx, plan)
      result.push({ slug: plan.entry.data.slug, action: plan.action, speciesId: id })
    }
    return result
  })
}
