import assert from 'node:assert/strict'
import { appendFile, copyFile, cp, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { createServer } from 'vite'
import { sha256 } from '../artwork.mjs'
import { directLoopback, reviewPath, sameOrigin } from '../local-access.mjs'
import { startPreview } from '../preview.mjs'
import { openBrowser } from './chromium.mjs'
import { sample, save, workspace } from './fixtures.mjs'

const input = process.env.COMPENDIUM_REVIEW_INPUT
const service = 'https://compendium-fixture.invalid'

test('private review requires a direct loopback socket, matching authority and same-origin request', () => {
  const request = {
    socket: { localPort: 5173, localAddress: '127.0.0.1', remoteAddress: '127.0.0.1' },
    headers: { host: 'localhost:5173' },
  }
  assert.ok(directLoopback(request) && sameOrigin(request))
  for (const address of ['localAddress', 'remoteAddress'])
    assert.equal(directLoopback({ ...request, socket: { ...request.socket, [address]: '192.0.2.1' } }), false)
  for (const host of ['review.example:5173', 'localhost:5174', 'localhost']) {
    assert.equal(directLoopback({ ...request, headers: { host } }), false)
  }
  for (const proxy of ['forwarded', 'via', 'x-forwarded-host', 'x-real-ip'])
    assert.equal(directLoopback({ ...request, headers: { ...request.headers, [proxy]: 'proxy' } }), false)
  for (const headers of [{ origin: 'http://localhost:5174' }, { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site' }])
    assert.equal(sameOrigin({ ...request, headers: { ...request.headers, ...headers } }), false)
})

test('incomplete catalogues and directories inside the application cannot activate main-menu review', async t => {
  await assert.rejects(startPreview({ input: process.cwd(), application: true }), /outside the project/)
  const dir = await workspace(t)
  const data = sample()
  data.status = 'draft'
  data.review.facts = null
  await save(dir, data)
  await assert.rejects(startPreview({ input: dir, application: true }), /delivery-lock|100-species/)
})

test('a changed draft in an otherwise complete private delivery prevents startup', async t => {
  assert.ok(input, 'Set COMPENDIUM_REVIEW_INPUT to the complete private directory.')
  const dir = await workspace(t)
  for (const folder of ['artwork', 'species'])
    await cp(resolve(input, folder), join(dir, folder), { recursive: true })
  await copyFile(resolve(input, 'delivery-lock.json'), join(dir, 'delivery-lock.json'))
  await appendFile(join(dir, 'species', 'gadda.json'), '\n')
  await assert.rejects(async () => {
    const server = await startPreview({ input: dir, application: true, port: 0 })
    await server.close()
  }, /delivery does not match.*gadda/)
})

async function requestSession(server) {
  const launch = new URL(server.launchUrl)
  return fetch(new URL(reviewPath + 'session', server.url), {
    method: 'POST', headers: { Origin: launch.origin, Authorization: 'Bearer ' + launch.hash.slice(1) },
  })
}

test('main-menu server serves only the verified delivery to the local review session and forgets it on restart', async t => {
  assert.ok(input, 'Set COMPENDIUM_REVIEW_INPUT to the complete private directory.')
  const server = await startPreview({ input, application: true, port: 0 })
  let current = server
  t.after(() => current.close())
  const at = resource => new URL(reviewPath + resource, server.url)
  assert.match(await (await fetch(server.url)).text(), /src="\/src\/main.tsx"/)
  const windowsLink = new URL(server.launchUrl)
  windowsLink.hostname = 'localhost'
  assert.equal((await fetch(windowsLink)).status, 200)
  const opener = await fetch(server.launchUrl)
  assert.equal(opener.headers.get('referrer-policy'), 'no-referrer')
  assert.ok(!(await opener.text()).includes(new URL(server.launchUrl).hash.slice(1)))
  const unauthorised = await fetch(at('index'))
  assert.equal(unauthorised.status, 401)
  assert.equal(unauthorised.headers.get('cache-control'), 'no-store')
  assert.equal((await fetch(at('session'), { method: 'POST' })).status, 403)

  const response = await requestSession(server)
  assert.equal(response.status, 204)
  const setCookie = response.headers.getSetCookie()[0]
  assert.match(setCookie, /HttpOnly; SameSite=Strict; Path=\/__compendium_review\//)
  const cookie = setCookie.split(';')[0]
  const headers = { Cookie: cookie }
  const get = path => fetch(at(path), { headers })
  for (const extra of [{ Origin: 'https://foreign.invalid' }, { 'Sec-Fetch-Site': 'same-site' }, { Via: '1.1 proxy' }])
    assert.equal((await fetch(at('index'), { headers: { ...headers, ...extra } })).status, 403)
  assert.equal((await fetch(at('profile/2'), { method: 'PUT', headers })).status, 405)
  const list = await (await get('index')).json()
  assert.equal(list.length, 100)
  assert.equal(list.filter(e => e.species_id > 0).length, 27)
  assert.equal(new Set(list.map(e => e.species_id)).size, 100)
  for (const e of list) {
    const source = JSON.parse(await readFile(resolve(input, 'species', e.slug + '.json'), 'utf8'))
    const res = await get('profile/' + e.species_id)
    assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin')
    const p = await res.json()
    assert.equal(source.status, 'draft')
    assert.equal(p.factsReviewedOn, null)
    assert.equal(p.scientific_name, source.scientificName)
    assert.deepEqual(p.facts, source.facts)
    assert.deepEqual(p.sources, source.sources)
    assert.equal(p.description, source.description)
    assert.equal(p.distributionHabitat, source.distributionHabitat)
    for (const variant of ['desktop', 'mobile']) {
      const expected = source.assets[source.image[variant]].sha256
      const art = await get(p.artwork[variant].path)
      assert.equal(art.headers.get('content-type'), 'image/webp')
      assert.equal(sha256(Buffer.from(await art.arrayBuffer())), expected)
    }
  }
  const pin = await (await get('profile/2')).json()
  assert.equal((await fetch(at(pin.artwork.desktop.path))).status, 401)
  const publicPath = await fetch(new URL(pin.artwork.desktop.path, server.url), { headers: { Accept: 'image/webp' } })
  assert.notEqual(publicPath.headers.get('content-type'), 'image/webp')
  assert.equal((await get('not-a-resource')).status, 404)
  const port = Number(new URL(server.url).port)
  await server.close()
  current = await startPreview({ input, application: true, port })
  assert.notEqual(current.launchUrl, server.launchUrl)
  assert.equal((await requestSession(server)).status, 403)
  assert.equal((await get('index')).status, 401)
})

// Exercise the real session restore path against an offline Auth fixture. The
// non-production URL is intercepted in Chromium before a network connection.
async function installFixture(context, origin, signedIn) {
  const calls = []
  if (signedIn) {
    const user = { id: '00000000-0000-4000-8000-000000000033', aud: 'authenticated',
      role: 'authenticated', app_metadata: {}, user_metadata: {} }
    const now = Math.floor(Date.now() / 1000)
    const claims = { sub: user.id, role: user.role, iat: now, exp: now + 3600 }
    const encode = v => Buffer.from(JSON.stringify(v)).toString('base64url')
    const session = { user, access_token: [encode({ alg: 'HS256', typ: 'JWT' }), encode(claims), 'Zml4dHVyZQ'].join('.'),
      refresh_token: 'offline-fixture', token_type: 'bearer', expires_in: 3600, expires_at: claims.exp }
    await context.addInitScript(({ origin, session }) => {
      if (location.origin === origin) localStorage.setItem('sb-compendium-fixture-auth-token', JSON.stringify(session))
    }, { origin, session })
  }
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin && url.pathname === '/map-styles/fiskekartan.json')
      return route.fulfill({ json: { version: 8, sources: {}, layers: [] } })
    if (url.origin === service) {
      calls.push({ path: url.pathname, method: request.method() })
      const data = url.pathname.endsWith('/profiles') ? { username: 'Local reviewer' } : []
      return route.fulfill({ json: data })
    }
    if (url.origin !== origin && ['http:', 'https:'].includes(url.protocol)) return route.abort()
    return route.continue()
  })
  return calls
}

async function browse(page) {
  const button = page.getByRole('button', { name: 'Browse Species', exact: true })
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
}

async function openMenu(page, mobile) {
  if (mobile) await page.getByRole('button', { name: 'Open navigation menu' }).tap()
  const launcher = page.getByRole('button', { name: 'Fish Compendium', exact: true })
  if (mobile) await launcher.tap()
  else await launcher.press('Enter')
}

async function checkRenderedProfile(book, d, lang, mobile, origin) {
  await book.getByRole('heading', { level: 1, name: d.names[lang], exact: true }).waitFor()
  const rendered = await book.locator('.fc-profile').evaluate(async article => {
    const img = article.querySelector('.fc-habitat img')
    await img.decode()
    return {
      scientificName: article.querySelector('.fc-byline i').textContent,
      art: img.currentSrc,
      headings: [...article.querySelectorAll('.fc-facts h3')].map(n => n.textContent),
      chapters: [...article.querySelectorAll('.fc-chapters p')].map(n => n.textContent),
      links: [...article.querySelectorAll('.fc-sources a')].map(a => a.getAttribute('href')),
    }
  })
  const digest = d.assets[d.image[mobile ? 'mobile' : 'desktop']].sha256
  assert.deepEqual(rendered, {
    scientificName: d.scientificName,
    art: origin + reviewPath + 'compendium/images/' + digest + '.webp',
    headings: ['Size & Weight', 'Family', 'Diet', 'Habitat'],
    chapters: [d.description, d.distributionHabitat],
    links: d.sources.map(s => s.url),
  }, d.slug)
}

test('ordinary Fiskekartan opens Atlantis through its main menu for a guest and a restored member', async t => {
  assert.ok(input, 'Set COMPENDIUM_REVIEW_INPUT to the private delivery.')
  // Only this test process reads these values. The real local .env takes no part.
  const env = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY']
  const saved = env.map(k => process.env[k])
  process.env[env[0]] = service
  process.env[env[1]] = 'sb_publishable_main_menu_offline_fixture'
  t.after(() => env.forEach((key, i) => {
    if (saved[i] === undefined) delete process.env[key]
    else process.env[key] = saved[i]
  }))
  const server = await startPreview({ application: true, input, port: 0 })
  t.after(server.close)
  const origin = new URL(server.url).origin
  const browser = await openBrowser()
  t.after(() => browser.close())
  const rows = JSON.parse(await readFile(join(input, 'delivery-lock.json'), 'utf8'))
  const sources = await Promise.all(rows.map(async row =>
    JSON.parse(await readFile(join(input, 'species', row.slug + '.json'), 'utf8'))))

  for (const mobile of [false, true]) {
    const role = mobile ? 'signed-in member on a touch phone' : 'guest with a desktop keyboard'
    await t.test(role, async () => {
      const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
        isMobile: mobile, hasTouch: mobile })
      try {
        context.setDefaultTimeout(20000)
        const calls = await installFixture(context, origin, mobile)
        const page = await context.newPage()
        await page.goto(server.url)
        await page.getByRole('button', { name: 'Continue', exact: true }).click()
        if (mobile) {
          const menu = page.getByRole('button', { name: 'Open navigation menu' })
          await menu.tap()
          await page.getByRole('button', { name: 'My Favourites', exact: true }).waitFor()
          await menu.tap()
        } else {
          assert.equal(await page.getByRole('button', { name: 'My Favourites', exact: true }).count(), 0)
          await openMenu(page, false)
          await page.getByText(/Open the local review link printed in the terminal/).waitFor()
        }
        await page.goto(server.launchUrl)
        await page.waitForURL(server.url)
        assert.equal(new URL(page.url()).hash, '')
        await openMenu(page, mobile)
        const book = page.getByRole('dialog', { name: 'Fish Compendium' })
        await book.getByText('Unpublished', { exact: true }).waitFor()
        await browse(page)
        await page.locator('.fc-entries li:nth-child(100)').waitFor({ state: 'attached' })
        assert.equal(await page.locator('.fc-entries li').count(), 100)

        const search = page.getByLabel('Search fish')
        // The Swedish substring also matches the registered alias for garfish.
        for (const [term, names] of [['Gädda', ['Belone belone', 'Esox lucius']], ['Northern pike', ['Esox lucius']],
          ['Aspius aspius', ['Leuciscus aspius']], ['Silurus glanis', ['Silurus glanis']]]) {
          await search.fill(term)
          assert.deepEqual((await page.locator('.fc-entries i').allTextContents()).sort(), names)
        }
        await search.fill('')
        const lang = mobile ? 'sv' : 'en'
        await page.getByLabel('Fish Name Language').selectOption(lang)
        const byName = (a, b) => a.names[lang].localeCompare(b.names[lang], lang, { sensitivity: 'accent' })
        const wholeBook = [...sources].sort(byName)
        await page.locator('.fc-entries button').first().click()
        const next = page.getByRole('button', { name: 'Next', exact: true })
        for (const [i, d] of wholeBook.entries()) {
          if (i) {
            if (mobile) await next.tap()
            else await next.press('Enter')
          }
          await checkRenderedProfile(book, d, lang, mobile, origin)
        }
        assert.ok(await next.isDisabled())
        await browse(page)
        await page.getByLabel('Region').selectOption('europe')
        await page.getByLabel('Water Type').selectOption('freshwater')
        const expected = sources.filter(d => d.regions.includes('europe') && d.waterTypes.includes('freshwater'))
          .sort(byName)
        assert.ok(expected.length > 2 && expected.length < 100)
        assert.deepEqual(await page.locator('.fc-entries strong').allTextContents(), expected.map(d => d.names[lang]))
        await page.locator('.fc-entries button').first().click()
        for (const [i, d] of expected.slice(0, 2).entries()) {
          if (i) await page.getByRole('button', { name: 'Next', exact: true }).click()
          await book.getByRole('heading', { level: 1, name: d.names[lang], exact: true }).waitFor()
          assert.equal(await page.getByRole('button', { name: 'Previous', exact: true }).isDisabled(), i === 0)
        }
        await page.getByRole('button', { name: 'Previous', exact: true }).click()
        await book.getByRole('heading', { level: 1, name: expected[0].names[lang], exact: true }).waitFor()
        await browse(page)
        await page.getByLabel('Region').selectOption('antarctica')
        await page.getByText(/No species match/).waitFor()
        await page.getByRole('button', { name: 'Clear filters' }).click()
        // A missing draft must not fall through to a public Supabase lookup or the pin register.
        const candidate = sources.find(d => d.slug.startsWith('eu-'))
        await search.fill(candidate.scientificName)
        await page.route('**' + reviewPath + 'profile/-*', route => route.fulfill({ json: null }))
        await page.locator('.fc-entries button').click()
        await page.getByText(/The species profile could not be loaded/).waitFor()
        if (mobile) await book.getByRole('button', { name: 'Close', exact: true }).tap()
        else await page.keyboard.press('Escape')
        await book.waitFor({ state: 'hidden' })
        await page.waitForFunction(mobile => mobile
          ? document.activeElement?.getAttribute('aria-label') === 'Open navigation menu'
          : document.activeElement?.getAttribute('data-menu-item') === 'fish-compendium', mobile)
        assert.ok(!calls.some(c => /compendium|search_species|get_species/.test(c.path)))
        assert.ok(!calls.some(c => /\/(species|pin_species)$/.test(c.path) && !['GET', 'HEAD'].includes(c.method)))
      } finally {
        await context.close()
      }
    })
  }

  await t.test('a pin draft still searches the database register and keeps its real selection ID', async () => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })
    try {
      await installFixture(context, origin, true)
      const queries = []
      const localReads = []
      const page = await context.newPage()
      page.on('request', request => {
        if (request.url().startsWith(origin + reviewPath + 'profile/')) localReads.push(request.url())
      })
      const pinSpecies = { species_id: 2, slug: 'gadda', scientific_name: 'Esox lucius',
        name_sv: 'Gädda', name_en: 'Northern pike' }
      await page.route(service + '/rest/v1/rpc/search_species', route => {
        const { p_query } = route.request().postDataJSON()
        queries.push(p_query)
        return route.fulfill({ json: p_query === pinSpecies.scientific_name ? [pinSpecies] : [] })
      })
      await page.goto(server.launchUrl)
      await page.waitForURL(server.url)
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      const canvas = page.locator('.maplibregl-canvas')
      await canvas.waitFor()
      // MapLibre's keyboard zoom reaches the ordinary flat-map placement mode.
      for (let i = 0; i < 5; i++) await canvas.press('Shift+Equal', { delay: 350 })
      const add = page.getByRole('button', { name: 'Place a fishing spot' })
      await add.click()
      await canvas.click({ position: { x: 700, y: 380 } })
      const form = page.getByRole('dialog', { name: 'Add Fishing Spot' })
      const search = form.getByLabel('Search fish species')
      const candidate = sources.find(d => d.slug.startsWith('eu-'))
      await search.fill(candidate.scientificName)
      await form.getByText('No matching species.').waitFor()
      await search.fill(pinSpecies.scientific_name)
      await form.getByRole('list', { name: 'Matching species' }).getByRole('button').click()
      assert.equal(await form.locator('.species-picker__chip').getAttribute('data-species-id'), '2')
      assert.deepEqual(queries, [candidate.scientificName, pinSpecies.scientific_name])
      assert.deepEqual(localReads, [])
      await form.getByRole('button', { name: 'Cancel' }).click()
      await form.waitFor({ state: 'hidden' })
    } finally {
      await context.close()
    }
  })

  await t.test('ordinary dev with the private input configured still uses the published catalogue', async () => {
    const normal = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'silent' })
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    try {
      await normal.listen()
      const origin = 'http://127.0.0.1:' + normal.httpServer.address().port
      const calls = await installFixture(context, origin, false)
      const page = await context.newPage()
      await page.goto(origin)
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await openMenu(page, false)
      await page.getByText('No species profiles have been published yet.').waitFor()
      assert.equal(await page.getByText('Unpublished').count(), 0)
      assert.ok(calls.some(c => c.path.endsWith('/rpc/list_compendium_species')))
      const privateIndex = await context.request.get(origin + reviewPath + 'index', { headers: { Accept: 'application/json' } })
      assert.ok(!privateIndex.headers()['content-type']?.includes('application/json'))
    } finally {
      await context.close()
      await normal.close()
    }
  })

})
