import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createServer } from 'vite'
import { loadCatalog } from './catalog.mjs'
import { sha256, sourceFile } from './artwork.mjs'

// Read the three identities and aliases from the immutable FL6 seed. This is
// only the offline preview. The public app obtains actual IDs and aliases from B1.
async function pilotRegister(root) {
  const seed = await readFile(resolve(root, 'supabase/migrations/20261119005326_species_seed.sql'), 'utf8')
  const pilots = new Map()
  const speciesRows = /^\s*\('([^']+)', '[^']+', '[^']+', '[^']+', 'approved'\)/gm
  let id = 0
  for (const [, slug] of seed.matchAll(speciesRows)) {
    id++
    if (['roding', 'gadda', 'torsk'].includes(slug)) pilots.set(slug, { id, aliases: [] })
  }
  if (pilots.size !== 3) throw new Error('Could not resolve the three FL6 pilot identities')
  for (const [, slug, lang, name] of seed.matchAll(/^\s*\('([^']+)', '([^']+)', '([^']+)'\)/gm)) {
    pilots.get(slug)?.aliases.push({ lang, name })
  }
  return pilots
}
const prefix = '/__compendium_review/'
export async function startPreview({
  root = process.cwd(),
  input = resolve(root, process.env.COMPENDIUM_REVIEW_INPUT || 'compendium'),
  port = 4174,
} = {}) {
  const catalogue = await loadCatalog(input, { previewDrafts: true })
  const pilots = await pilotRegister(root)
  const profiles = new Map(),
    images = new Map(),
    index = []
  for (const e of catalogue) {
    const d = e.data,
      seed = pilots.get(d.slug)
    if (!seed) continue
    const id = seed.id
    const { artwork, baits } = e.preview ?? e
    if (!artwork?.desktop || !d.description || !d.distributionHabitat)
      throw new Error('Missing preview content: ' + d.slug)
    const row = {
      species_id: id,
      slug: d.slug,
      scientific_name: d.scientificName,
      revision: d.revision,
      names: d.names,
      aliases: [
        ...seed.aliases,
        ...Object.entries(d.aliases).flatMap(([lang, values]) => values.map((name) => ({ lang, name }))),
      ],
      regions: d.regions,
      water_types: d.waterTypes,
    }
    index.push(row)
    profiles.set(String(id), {
      ...row,
      facts: d.facts,
      description: d.description,
      distributionHabitat: d.distributionHabitat,
      preferredBaits: baits,
      artwork,
      sources: d.sources,
      factsReviewedOn: d.review.facts?.date ?? null,
      artReviewedOn: d.review.art?.date ?? null,
    })
    for (const asset of Object.values(d.assets))
      if (asset.status === 'reviewed')
        images.set('/compendium/images/' + asset.sha256 + '.webp', {
          file: await sourceFile(resolve(input, 'artwork'), asset.file),
          digest: asset.sha256,
        })
  }
  const plugin = {
    name: 'local-fish-editorial-review',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const host = req.headers.host ?? ''
        const address = req.socket.remoteAddress
        const origin = req.headers.origin
        if (
          !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address) ||
          !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ||
          (origin && origin !== 'http://' + host) ||
          req.headers['sec-fetch-site'] === 'cross-site'
        ) {
          res.writeHead(403)
          res.end()
          return
        }
        const path = new URL(req.url, 'http://' + host).pathname
        if (path === '/' && req.method === 'GET') {
          res.writeHead(302, { Location: prefix })
          res.end()
          return
        }
        if (!path.startsWith(prefix) && !path.startsWith('/compendium/images/')) return next()
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('X-Content-Type-Options', 'nosniff')
        if (!['GET', 'HEAD'].includes(req.method)) {
          res.writeHead(405)
          res.end()
          return
        }
        try {
          let payload, type
          if (path === prefix) {
            payload = await server.transformIndexHtml(
              path,
              '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fish Compendium · Editorial preview</title></head><body><div id="root"></div><script type="module" src="/scripts/compendium/preview/main.tsx"></script></body></html>'
            )
            type = 'text/html; charset=utf-8'
          } else if (path === prefix + 'index' || /^\/__compendium_review\/profile\/\d+$/.test(path)) {
            payload = JSON.stringify(
              path === prefix + 'index' ? index : (profiles.get(path.split('/').at(-1)) ?? null)
            )
            type = 'application/json; charset=utf-8'
          } else if (images.has(path)) {
            const { file, digest } = images.get(path)
            payload = await readFile(file)
            if (sha256(payload) !== digest) throw new Error('Image changed since validation')
            type = 'image/webp'
          } else {
            res.writeHead(404)
            res.end()
            return
          }
          res.writeHead(200, { 'Content-Type': type })
          res.end(req.method === 'HEAD' ? undefined : payload)
        } catch {
          res.writeHead(500)
          res.end('Editorial resource unavailable. Check the manifest and restart the preview.')
        }
      })
    },
  }
  const server = await createServer({
    root,
    envDir: false,
    plugins: [plugin],
    server: { host: '127.0.0.1', port, strictPort: true, cors: false, hmr: false, open: false },
  })
  await server.listen()
  return { url: 'http://127.0.0.1:' + server.httpServer.address().port + prefix, close: () => server.close() }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  startPreview()
    .then(({ url }) => console.log('Local editorial preview: ' + url))
    .catch((error) => {
      console.error('Could not start the editorial preview:', error.message)
      process.exitCode = 1
    })
}
