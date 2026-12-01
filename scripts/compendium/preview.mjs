import { readFile, realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createServer } from 'vite'
import { loadCatalog } from './catalog.mjs'
import { sha256, sourceFile } from './artwork.mjs'
import { readSeedRegister, reviewIdentity } from './review-registry.mjs'
import { createLocalAccess, directLoopback, privateHeaders, reviewPath, sameOrigin } from './local-access.mjs'

function outside(parent, child) {
  const part = relative(parent, child)
  return isAbsolute(part) || part === '..' || part.startsWith('..' + sep)
}

async function verifyMenuDelivery(input, catalogue, register) {
  const rows = JSON.parse(await readFile(resolve(input, 'delivery-lock.json'), 'utf8'))
  const lock = new Map(rows.map(row => [row.slug, row]))
  if (rows.length !== 100 || lock.size !== 100 || catalogue.length !== 100 ||
      catalogue.filter(e => register.has(e.data.slug)).length !== register.size)
    throw new Error('Use the complete private 100-species delivery, including its 27 register species.')
  for (const { data, sourceSha256, preview } of catalogue) {
    const row = lock.get(data.slug)
    if (!row || row.scientificName !== data.scientificName || row.profileSha256 !== sourceSha256 ||
        data.status !== 'draft' || data.review.facts !== null || !preview?.artwork.mobile ||
        row.desktopSha256 !== data.assets[data.image.desktop]?.sha256 ||
        row.mobileSha256 !== data.assets[data.image.mobile]?.sha256)
      throw new Error('Private delivery does not match the reviewed handoff: ' + data.slug)
  }
}

export async function startPreview({
  root = process.cwd(),
  input = process.env.COMPENDIUM_REVIEW_INPUT,
  application = false,
  port = application ? 5173 : 4174,
} = {}) {
  if (!input) throw new Error('Set COMPENDIUM_REVIEW_INPUT to the prepared private B1 catalogue directory.')
  root = await realpath(root)
  input = await realpath(resolve(root, input))
  if (application && (!outside(root, input) || !outside(input, root)))
    throw new Error('Keep the private catalogue in a separate directory outside the project.')
  const catalogue = await loadCatalog(input, { previewDrafts: true })
  const register = await readSeedRegister(root)
  const access = application ? createLocalAccess() : null
  if (application) await verifyMenuDelivery(input, catalogue, register)
  const profiles = new Map(),
    images = new Map(),
    index = []
  for (const e of catalogue) {
    const d = e.data
    const { id, aliases } = reviewIdentity(d, register)
    if (profiles.has(String(id))) throw new Error('Duplicate local review ID: ' + id)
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
        ...aliases,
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
      if (server.config.server.host !== '127.0.0.1' || server.config.server.middlewareMode)
        throw new Error('Private review requires its own loopback listener.')
      server.middlewares.use(async (req, res, next) => {
        if (!directLoopback(req)) {
          privateHeaders(res)
          res.writeHead(403).end()
          return
        }
        const path = req.url.split('?')[0]
        if (!application && path === '/' && req.method === 'GET') {
          res.writeHead(302, { Location: reviewPath }).end()
          return
        }
        // Only the standalone viewer historically served images at the public
        // image path. In the main app that path still belongs to published art.
        const legacyImage = !application && path.startsWith('/compendium/images/')
        if (!path.startsWith(reviewPath) && !legacyImage) return next()
        privateHeaders(res)
        if (!sameOrigin(req)) {
          res.writeHead(403).end()
          return
        }
        if (access && !access.allow(req, res, path)) return
        const resource = legacyImage ? path : '/' + path.slice(reviewPath.length)
        if (!['GET', 'HEAD'].includes(req.method)) {
          res.writeHead(405)
          res.end()
          return
        }
        try {
          let payload, type
          if (!application && path === reviewPath) {
            payload = await server.transformIndexHtml(
              path,
              '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fish Compendium · Editorial preview</title></head><body><div id="root"></div><script type="module" src="/scripts/compendium/preview/main.tsx"></script></body></html>'
            )
            type = 'text/html; charset=utf-8'
          } else if (path === reviewPath + 'index' || /^\/__compendium_review\/profile\/-?\d+$/.test(path)) {
            payload = JSON.stringify(
              path === reviewPath + 'index' ? index : (profiles.get(path.split('/').at(-1)) ?? null)
            )
            type = 'application/json; charset=utf-8'
          } else if (images.has(resource)) {
            const { file, digest } = images.get(resource)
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
    // The full app uses its usual local Auth configuration. No editorial path,
    // draft content or launch secret belongs in Vite's client defines.
    ...(application
      ? { define: { __FISKEKARTAN_MENU_REVIEW__: true }, cacheDir: 'node_modules/.vite-compendium-local' }
      : { envDir: false }),
    plugins: [plugin],
    server: {
      host: '127.0.0.1', port, strictPort: true, cors: false, hmr: false, open: false,
      fs: { strict: true, allow: [root] },
    },
  })
  try {
    await server.listen()
  } catch (error) {
    await server.close()
    throw error
  }
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  return {
    url: origin + (application ? '/' : reviewPath),
    launchUrl: origin + (access?.launchPath ?? reviewPath),
    close: () => server.close(),
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2)
  if (args.length && !(args.length === 1 && args[0] === '--app'))
    throw new Error('Use npm run dev:compendium or npm run compendium:preview without additional flags.')
  const application = args.length === 1
  startPreview({ application })
    .then(({ launchUrl }) => {
      const url = new URL(launchUrl)
      // Match the hostname Vite normally prints, so existing localhost Auth sessions are available.
      if (application) url.hostname = 'localhost'
      console.log(application ? 'Open Fiskekartan for local review:' : 'Local editorial preview:', url.href)
    })
    .catch((error) => {
      console.error('Could not start the editorial preview:', error.message)
      process.exitCode = 1
    })
}
