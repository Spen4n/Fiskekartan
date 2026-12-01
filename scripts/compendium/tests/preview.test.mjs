import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { build, createServer } from 'vite'
import { sha256 } from '../artwork.mjs'
import { loadCatalog } from '../catalog.mjs'
import { startPreview } from '../preview.mjs'
import { pixels, sample, save, workspace } from './fixtures.mjs'

test('local review renders drafts without publishing, exposes only verified art, and rejects external origins', async (t) => {
  const input = await workspace(t)
  const d = sample('gadda')
  d.scientificName = 'Esox lucius'
  d.taxon = { authority: 'gbif', key: '2346633' }
  d.status = 'draft'
  d.review.facts = null
  await save(input, d)
  const review = await startPreview({ input, port: 0 })
  t.after(review.close)
  const at = (tail) => new URL(tail, review.url)
  assert.match(await (await fetch(review.url)).text(), /Editorial preview/)
  const list = await (await fetch(at('index'))).json()
  assert.deepEqual(
    list.map((e) => e.species_id),
    [2]
  )
  assert.equal(list[0].description, undefined)
  assert.ok(list[0].aliases.some((a) => a.lang === 'en' && a.name === 'pike'))
  const detail = await fetch(at('profile/2'))
  assert.equal(detail.headers.get('cache-control'), 'no-store')
  const p = await detail.json()
  assert.equal(p.description, d.description)
  assert.equal(p.factsReviewedOn, null)
  assert.equal(p.preferredBaits[0].illustration.path, p.artwork.desktop.path)
  assert.equal(p.review, undefined)
  const art = at('/' + p.artwork.desktop.path)
  const image = await fetch(art)
  assert.equal(image.headers.get('content-type'), 'image/webp')
  assert.equal(sha256(Buffer.from(await image.arrayBuffer())), sha256(pixels))
  assert.equal(await (await fetch(at('profile/900'))).json(), null)
  assert.equal((await fetch(at('index'), { method: 'POST' })).status, 405)
  assert.equal((await fetch(at('/compendium/images/unknown.webp'))).status, 404)
  assert.equal((await fetch(at('index'), { headers: { Origin: 'https://unrelated.test' } })).status, 403)
  assert.equal((await fetch(art, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403)
  await writeFile(resolve(input, 'artwork/test.webp'), 'changed after verification')
  assert.equal((await fetch(art)).status, 500)
  await writeFile(resolve(input, 'artwork/test.webp'), pixels)
  const [normal] = await loadCatalog(input)
  assert.equal(normal.data.status, 'draft')
  assert.deepEqual(normal.assets, [])
  assert.equal(normal.preview, undefined)
  assert.ok(!normal.fingerprint)
})

test('ordinary Vite has no review API and protects local source files', async (t) => {
  const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'silent' })
  await vite.listen()
  t.after(() => vite.close())
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
  for (const path of ['/__compendium_review/index', '/__compendium_review/profile/2']) {
    const response = await fetch(origin + path, { headers: { Accept: 'application/json' } })
    assert.ok(!response.headers.get('content-type')?.includes('application/json'))
    assert.ok(!(await response.text()).includes('distributionHabitat'))
  }
  const input = resolve(process.env.COMPENDIUM_REVIEW_INPUT)
  const external = resolve(input, 'species', 'gadda.json').replaceAll('\\', '/')
  for (const path of ['/compendium/species/gadda.json', '/compendium/artwork/gadda_desktop.webp', '/@fs/' + external]) {
    const response = await fetch(origin + path, { headers: { Accept: 'application/json,image/webp' } })
    assert.ok([403, 404].includes(response.status))
  }
})

test('pilot files validate through the ordinary B1 import path and share the same editorial projection', async () => {
  assert.ok(process.env.COMPENDIUM_REVIEW_INPUT, 'Set COMPENDIUM_REVIEW_INPUT to the prepared private B1 catalogue.')
  const root = resolve(process.env.COMPENDIUM_REVIEW_INPUT)
  const entries = await loadCatalog(root, { previewDrafts: true })
  const pilots = entries.filter((e) => ['gadda', 'roding', 'torsk'].includes(e.data.slug))
  assert.equal(pilots.length, 3)
  for (const e of pilots) {
    const plate = (e.preview ?? e).artwork
    const decoded = (name) => readFile(resolve(root, 'artwork', e.data.assets[e.data.image[name]].file))
    for (const variant of ['desktop', 'mobile']) {
      assert.equal(plate[variant].path, 'compendium/images/' + sha256(await decoded(variant)) + '.webp')
      assert.ok(plate[variant].width > 0 && plate[variant].height > 0)
    }
    if (e.data.status === 'draft') {
      assert.deepEqual(e.assets, [])
      assert.ok(!e.fingerprint)
    }
  }
})

test('ordinary dev and production build reject a private handoff unpacked under public assets', async (t) => {
  const input = await workspace(t)
  const nested = resolve(input, 'misplaced-catalogue')
  await mkdir(nested)
  await writeFile(resolve(nested, 'delivery-lock.json'), '[]')
  const config = { publicDir: input, logLevel: 'silent' }
  await assert.rejects(createServer(config), /Move the private Fish Compendium handoff/)
  await assert.rejects(build({ ...config, build: { write: false } }), /Move the private Fish Compendium handoff/)
})
