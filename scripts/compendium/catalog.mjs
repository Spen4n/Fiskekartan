import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { inspectWebp, sha256, sourceFile } from './artwork.mjs'

const regions = ['europe', 'asia', 'africa', 'north-america', 'south-america', 'oceania', 'antarctica']
const waters = ['freshwater', 'saltwater']
const groups = [
  'identity',
  'classification',
  'sizeWeight',
  'family',
  'diet',
  'habitat',
  'description',
  'distributionHabitat',
  'preferredBaits'
]
const statuses = ['draft', 'approved', 'verified']
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const langPattern = /^[a-z]{2}$/
function requireValue(ok, message) {
  if (!ok) throw new Error(message)
}
function record(value, label, keys) {
  requireValue(
    value !== null && typeof value === 'object' && !Array.isArray(value),
    label + ' must be an object'
  )
  if (!keys) return
  for (const key of Object.keys(value)) requireValue(keys.includes(key), label + ': unknown field ' + key)
  for (const key of keys) requireValue(Object.hasOwn(value, key), label + ': missing field ' + key)
}
function text(value, label) {
  requireValue(
    typeof value === 'string' && value.length && value === value.trim() && value === value.normalize('NFC'),
    label + ' needs non-empty, trimmed NFC text'
  )
}
function array(value, label) {
  requireValue(Array.isArray(value), label + ' must be an array')
}
function choices(value, allowed, label, required) {
  array(value, label)
  requireValue(
    value.every((v) => allowed.includes(v)) &&
      new Set(value).size === value.length &&
      (!required || value.length),
    'Invalid or missing ' + label
  )
}
function date(value, label) {
  const ms = typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && Date.parse(value)
  requireValue(
    typeof ms === 'number' && Number.isFinite(ms) && new Date(ms).toISOString().startsWith(value),
    'Invalid date for ' + label
  )
}
function evidence(value, gap, label, reviewed) {
  if (gap !== null) text(gap, label + ' gap')
  requireValue(value === null || gap === null, label + ' cannot have a value and a gap')
  requireValue(
    !reviewed || value !== null || gap !== null,
    label + ' needs a reviewed value or an explanation'
  )
}
function stable(value) {
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, stable(value[k])])
    )
  return value
}
function identity(d) {
  requireValue(
    d.schemaVersion === 1 && statuses.includes(d.status),
    d.status === 'reviewed'
      ? "status 'reviewed' is no longer supported; use 'approved' or 'verified'"
      : 'Unsupported schemaVersion or status'
  )
  requireValue(
    Number.isSafeInteger(d.revision) && d.revision > 0 && d.revision <= 2147483647,
    'revision must be a positive PostgreSQL integer'
  )
  text(d.slug, 'slug')
  requireValue(slugPattern.test(d.slug), 'Invalid slug')
  text(d.scientificName, 'scientificName')
  if (d.taxon !== null) {
    record(d.taxon, 'taxon', ['authority', 'key'])
    text(d.taxon.authority, 'taxon authority')
    requireValue(slugPattern.test(d.taxon.authority), 'Use a lowercase taxon authority')
    text(d.taxon.key, 'taxon key')
  }
  record(d.names, 'names')
  text(d.names.en, 'English name')
  record(d.aliases, 'aliases')
  for (const [lang, name] of Object.entries(d.names)) {
    requireValue(langPattern.test(lang), 'Invalid name language')
    text(name, 'name')
  }
  for (const [lang, values] of Object.entries(d.aliases)) {
    requireValue(langPattern.test(lang), 'Invalid alias language')
    array(values, 'aliases')
    for (const alias of values) text(alias, 'alias')
    requireValue(new Set(values).size === values.length, 'Duplicate alias')
  }
}
function content(d, reviewed) {
  record(d.facts, 'facts', ['sizeWeight', 'family', 'diet', 'habitat'])
  const size = d.facts.sizeWeight
  record(size, 'sizeWeight', ['lengthCm', 'lengthGap', 'weightKg', 'weightGap', 'exceptional'])
  for (const [key, gap] of [
    ['lengthCm', 'lengthGap'],
    ['weightKg', 'weightGap']
  ]) {
    const pair = size[key]
    if (pair !== null)
      requireValue(
        Array.isArray(pair) &&
          pair.length === 2 &&
          pair.every((n) => Number.isFinite(n) && n > 0) &&
          pair[0] <= pair[1],
        'Invalid typical range: ' + key
      )
    evidence(pair, size[gap], key, reviewed)
  }
  if (size.exceptional !== null) text(size.exceptional, 'exceptional values')
  for (const key of ['family', 'diet', 'habitat']) {
    const fact = d.facts[key]
    record(fact, key, ['text', 'gap'])
    if (fact.text !== null) text(fact.text, key)
    evidence(fact.text, fact.gap, key, reviewed)
  }
  for (const key of ['description', 'distributionHabitat'])
    if (reviewed || d[key] !== null) text(d[key], key)
  choices(d.regions, regions, 'regions', reviewed)
  choices(d.waterTypes, waters, 'waterTypes', reviewed)
  record(d.review, 'review')
  const hasPublication = Object.hasOwn(d.review, 'publication')
  record(d.review, 'review', hasPublication ? ['facts', 'art', 'publication'] : ['facts', 'art'])
  const { facts, art, publication } = d.review
  if (art !== null || reviewed) {
    record(art, 'art review', ['by', 'date'])
    text(art.by, 'reviewer')
    date(art.date, 'art review')
  }
  if (publication != null || reviewed) {
    requireValue(publication != null, 'Published status needs review.publication {by, date}')
    record(publication, 'publication review', ['by', 'date'])
    text(publication.by, 'reviewer')
    date(publication.date, 'publication review')
  }
  if (d.status === 'verified') {
    requireValue(facts !== null, 'Verified status needs a facts review {by, date, method}')
    record(facts, 'facts review', ['by', 'date', 'method'])
  } else if (facts !== null) {
    record(facts, 'facts review', Object.hasOwn(facts, 'method') ? ['by', 'date', 'method'] : ['by', 'date'])
  }
  if (facts !== null) {
    text(facts.by, 'reviewer')
    date(facts.date, 'facts review')
    if (Object.hasOwn(facts, 'method')) text(facts.method, 'facts review method')
  }
  array(d.preferredBaits, 'preferredBaits')
  for (const bait of d.preferredBaits) {
    record(bait, 'bait', ['category', 'description', 'asset'])
    text(bait.category, 'bait category')
    text(bait.description, 'bait description')
    if (reviewed) requireValue(bait.asset !== null, 'A published bait category needs an illustration')
  }
  array(d.sources, 'sources')
  const covered = new Set()
  for (const source of d.sources) {
    record(source, 'source', ['title', 'url', 'accessedOn', 'fields'])
    text(source.title, 'source title')
    text(source.url, 'source URL')
    const url = new URL(source.url)
    requireValue(
      ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password,
      'Invalid source URL'
    )
    date(source.accessedOn, 'source')
    choices(source.fields, groups, 'source fields', true)
    for (const field of source.fields) covered.add(field)
  }
  if (reviewed)
    for (const field of groups) {
      if (field === 'preferredBaits' && !d.preferredBaits.length) continue
      requireValue(covered.has(field), 'Missing source for ' + field)
    }
}
async function prepare(d, root, previewDrafts) {
  record(d, 'profile', [
    'schemaVersion',
    'status',
    'revision',
    'slug',
    'scientificName',
    'taxon',
    'names',
    'aliases',
    'regions',
    'waterTypes',
    'facts',
    'description',
    'distributionHabitat',
    'preferredBaits',
    'sources',
    'review',
    'image',
    'assets'
  ])
  identity(d)
  const reviewed = d.status !== 'draft'
  content(d, reviewed)
  const hasBand = Object.hasOwn(d.image, 'subjectBand')
  record(d.image, 'image', hasBand ? ['desktop', 'mobile', 'focus', 'subjectBand'] : ['desktop', 'mobile', 'focus'])
  const focus = d.image.focus
  requireValue(
    Array.isArray(focus) &&
      focus.length === 2 &&
      focus.every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
    'Invalid image focus [x,y]'
  )
  if (hasBand) {
    const band = d.image.subjectBand
    requireValue(Array.isArray(band) && band.length === 2 && band.every(Number.isFinite) &&
      band[0] >= 0 && band[0] < focus[1] && focus[1] < band[1] && band[1] <= 1,
      'Subject band must enclose the vertical focus inside the image')
  }
  record(d.assets, 'assets')
  const used = [d.image.desktop, d.image.mobile, ...d.preferredBaits.map((b) => b.asset)].filter(
    (k) => k !== null
  )
  if (reviewed) requireValue(d.image.desktop !== null, 'Missing desktop image')
  for (const k of used)
    requireValue(
      typeof k === 'string' && slugPattern.test(k) && Object.hasOwn(d.assets, k),
      'Unknown asset: ' + k
    )
  const assets = [],
    published = new Map()
  for (const [key, asset] of Object.entries(d.assets)) {
    requireValue(used.includes(key), 'Unreferenced asset ' + key)
    record(asset, 'asset', ['status', 'file', 'sha256', 'alt', 'credit', 'rights'])
    const file = await sourceFile(join(root, 'artwork'), asset.file)
    if (!reviewed && asset.status === 'temporary') continue
    requireValue(asset.status === 'reviewed', 'Temporary or unreviewed artwork cannot be published')
    for (const k of ['alt', 'credit', 'rights']) text(asset[k], 'artwork ' + k)
    const dimensions = await inspectWebp(file, asset.sha256)
    assets.push({ file, digest: asset.sha256 })
    published.set(key, {
      path: 'compendium/images/' + asset.sha256 + '.webp',
      ...dimensions,
      alt: asset.alt,
      credit: asset.credit,
      rights: asset.rights
    })
  }
  if (!reviewed && !previewDrafts) return { data: d, assets: [] }
  const artwork = {
    desktop: published.get(d.image.desktop),
    mobile: published.get(d.image.mobile) ?? null,
    focus,
    ...(hasBand ? { subjectBand: d.image.subjectBand } : {})
  }
  const baits = d.preferredBaits.map((b) => ({
    category: b.category,
    description: b.description,
    illustration: published.get(b.asset)
  }))
  if (!reviewed) return { data: d, assets: [], preview: { artwork, baits: baits.filter(b => b.illustration) } }
  const fingerprint = sha256(JSON.stringify(stable({ ...d, assets: Object.fromEntries(published) })))
  return { data: d, assets, artwork, baits, fingerprint }
}
export async function loadCatalog(root, { previewDrafts = false } = {}) {
  const files = (await readdir(join(root, 'species'))).filter((f) => f.endsWith('.json')).sort()
  requireValue(files.length, 'No species JSON files in species/')
  const entries = [],
    names = new Set(),
    taxa = new Set()
  for (const file of files) {
    try {
      const bytes = await readFile(join(root, 'species', file))
      const d = JSON.parse(bytes.toString('utf8'))
      const item = await prepare(d, root, previewDrafts)
      requireValue(file === d.slug + '.json', 'Filename must match slug')
      const name = d.scientificName.toLowerCase()
      requireValue(!names.has(name), 'Duplicate scientific name')
      names.add(name)
      if (d.taxon) {
        const key = JSON.stringify([d.taxon.authority, d.taxon.key])
        requireValue(!taxa.has(key), 'Duplicate taxon identity')
        taxa.add(key)
      }
      if (previewDrafts) item.sourceSha256 = sha256(bytes)
      entries.push(item)
    } catch (error) {
      throw new Error(file + ': ' + error.message, { cause: error })
    }
  }
  return entries
}
