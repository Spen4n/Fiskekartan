import assert from 'node:assert/strict'
import { access, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { build, preview } from 'vite'
import { sha256 } from '../artwork.mjs'
import { startPreview } from '../preview.mjs'
import { pixels, sample } from './fixtures.mjs'

async function openBrowser() {
  // Prefer an explicit executable, then a locally installed Edge/Chrome.
  const paths =
    process.platform === 'win32'
      ? [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
          .filter(Boolean)
          .flatMap((dir) => [
            join(dir, 'Microsoft/Edge/Application/msedge.exe'),
            join(dir, 'Google/Chrome/Application/chrome.exe'),
          ])
      : [
          '/usr/bin/chromium',
          '/usr/bin/google-chrome',
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        ]
  let executablePath = process.env.COMPENDIUM_BROWSER
  if (!executablePath) {
    for (const path of paths) {
      try {
        await access(path)
        executablePath = path
        break
      } catch {
        /* try the next browser */
      }
    }
  }
  if (!executablePath)
    throw new Error('Set COMPENDIUM_BROWSER to a local Chrome, Chromium or Edge executable.')
  return chromium.launch({
    executablePath,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  })
}
async function allFiles(dir) {
  const files = []
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, item.name)
    if (item.isDirectory()) files.push(...(await allFiles(path)))
    else files.push(path)
  }
  return files
}
async function screenshot(page, name) {
  if (process.env.COMPENDIUM_SCREENSHOTS)
    await page.screenshot({ path: join(process.env.COMPENDIUM_SCREENSHOTS, name + '.png') })
}

// The three approved portraits contain the entire fish between 19% and 51% of
// image height. Check that band (including the outermost fins), not just its focal point.
async function checkProfileLayout(page) {
  const layout = await page.evaluate(() => {
    const box = (selector) => document.querySelector(selector).getBoundingClientRect()
    const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    const img = document.querySelector('.fc-habitat img')
    const plate = img.getBoundingClientRect()
    const fish = {
      left: plate.left,
      right: plate.right,
      top: plate.top + plate.height * 0.19,
      bottom: plate.top + plate.height * 0.51,
    }
    const scroller = document.querySelector('.fc-page')
    const frame = scroller.getBoundingClientRect()
    const title = box('.fc-byline')
    const firstCard = box('.fc-facts > section')
    const previous = box('[aria-label="Previous"]'),
      next = box('[aria-label="Next"]')
    const floats = [
      '.fc-controls button',
      '.fc-close',
      '.fc-draft',
      '.fc-position',
      '[aria-label="Previous"]',
      '[aria-label="Next"]',
    ].map(box)
    return {
      width: innerWidth,
      height: innerHeight,
      scroll: scroller.scrollTop,
      fullPage: frame.top === 0 && Math.abs(frame.bottom - innerHeight) < 2,
      fits:
        scroller.scrollWidth <= scroller.clientWidth + 1 &&
        document.documentElement.scrollWidth <= innerWidth + 1,
      wholeFish:
        fish.left >= frame.left - 1 &&
        fish.right <= frame.right + 1 &&
        fish.top >= frame.top &&
        fish.bottom <= title.top &&
        Math.abs(plate.height - (plate.width * img.naturalHeight) / img.naturalWidth) < 1,
      controlsClear: floats.every(
        (a, i) => !overlap(a, fish) && floats.slice(i + 1).every((b) => !overlap(a, b))
      ),
      sideButtons:
        previous.left < innerWidth / 4 &&
        next.right > innerWidth * 0.75 &&
        previous.bottom <= title.top &&
        next.bottom <= title.top,
      touchTargets: [previous, next, floats[0], floats[1]].every((b) => b.width >= 44 && b.height >= 44),
      hero: (title.top - frame.top) / frame.height,
      visibleCard: Math.min(firstCard.bottom, frame.bottom) - firstCard.top,
    }
  })
  const context = JSON.stringify(layout)
  assert.ok(layout.fullPage && layout.fits && layout.scroll === 0, context)
  assert.ok(layout.wholeFish && layout.controlsClear && layout.sideButtons && layout.touchTargets, context)
  if (layout.width >= 768 && layout.height > 520)
    assert.ok(layout.hero >= 0.45 && layout.hero <= 0.5, context)
  assert.ok(layout.visibleCard >= 22, context)
}

async function checkCornerControls(page, hasFullscreen = false) {
  const clear = await page.evaluate((fullscreen) => {
    const controls = [
      document.querySelector('.fc-controls [aria-expanded]'),
      document.querySelector('.fc-close'),
    ]
    const [browse, close] = controls.map((el) => el.getBoundingClientRect())
    if (browse.left > 44 || innerWidth - close.right > (fullscreen ? 100 : 44)) return false
    if (fullscreen) controls.push(document.querySelector('[data-global-control]'))
    return controls.every((el) => {
      const r = el.getBoundingClientRect()
      return (
        r.top >= 0 &&
        r.bottom <= innerHeight &&
        el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      )
    })
  }, hasFullscreen)
  assert.ok(clear, 'Each corner control must be independently reachable while reading or browsing')
}

test('B2 in Chromium', async (t) => {
  const browser = await openBrowser()
  try {
    const review = await startPreview({ port: 0 })
    try {
      const index = await (await fetch(new URL('index', review.url))).json()
      const entries = index.sort((a, b) => a.names.en.localeCompare(b.names.en, 'en'))
      assert.equal(entries.length, 3)
      for (const [width, height] of [
        [2560, 1080],
        [1920, 1080],
        [1440, 900],
        [1366, 768],
        [1280, 720],
        [1024, 600],
        [768, 1024],
        [390, 844],
        [320, 568],
        [844, 390],
        [667, 375],
      ]) {
        await t.test('editorial art and controls at ' + width + ' × ' + height, async () => {
          const mobile = width < 768
          const touch = mobile || width === 768 || height <= 390
          const activate = (locator) => (touch ? locator.tap() : locator.click())
          const context = await browser.newContext({
            viewport: { width, height },
            hasTouch: touch,
            isMobile: touch,
          })
          try {
            context.setDefaultTimeout(12000)
            const page = await context.newPage()
            const errors = []
            page.on('pageerror', (e) => errors.push(e.message))
            await page.goto(review.url)
            const browse = page.getByRole('button', { name: 'Browse Species' })
            await browse.waitFor()
            assert.equal(await browse.getAttribute('aria-expanded'), String(!mobile))
            await screenshot(page, 'atlantis-' + width)
            await checkCornerControls(page)
            if (mobile) await activate(browse)
            await page.getByRole('button', { name: new RegExp(entries[0].scientific_name) }).click()
            for (const [i, e] of entries.entries()) {
              const data = await (await fetch(new URL('profile/' + e.species_id, review.url))).json()
              await page.getByRole('heading', { level: 1, name: e.names.en, exact: true }).waitFor()
              const plate = page.locator('.fc-habitat picture img')
              await plate.evaluate((img) => img.decode())
              const asset = mobile && data.artwork.mobile ? data.artwork.mobile : data.artwork.desktop
              assert.ok((await plate.evaluate((img) => img.currentSrc)).endsWith('/' + asset.path))
              assert.equal(await plate.evaluate((img) => img.naturalWidth), asset.width)
              assert.equal(
                await page
                  .getByRole('region', { name: 'Key Facts' })
                  .getByRole('heading', { level: 3 })
                  .count(),
                4
              )
              await checkProfileLayout(page)
              assert.equal(
                await page.getByRole('button', { name: 'Previous', exact: true }).isDisabled(),
                i === 0
              )
              assert.equal(
                await page.getByRole('button', { name: 'Next', exact: true }).isDisabled(),
                i === entries.length - 1
              )
              assert.ok(await page.getByText('Unpublished', { exact: true }).isVisible())
              await screenshot(page, e.slug + '-' + width)
              await page.getByText('Sources & illustration credits').click()
              assert.ok((await page.getByRole('link').count()) > 0)
              await page.getByRole('heading', { name: 'Distribution & Habitat' }).scrollIntoViewIfNeeded()
              await checkCornerControls(page)
              if (i + 1 < entries.length)
                await activate(page.getByRole('button', { name: 'Next', exact: true }))
            }
            assert.ok(await page.getByRole('button', { name: /Next/ }).isDisabled())
            await activate(page.getByRole('button', { name: 'Previous', exact: true }))
            await page
              .getByRole('heading', { level: 1, name: entries[entries.length - 2].names.en, exact: true })
              .waitFor()
            await activate(browse)
            await checkCornerControls(page)
            await page.getByLabel('Region').selectOption('antarctica')
            await page.getByText(/No species match/).waitFor()
            await page.getByRole('button', { name: 'Clear filters' }).click()
            await page.getByLabel('Fish Name Language').selectOption('sv')
            await page.getByLabel('Search fish').fill('esox')
            await page.getByRole('button', { name: /Gädda/ }).click()
            await page.getByRole('heading', { name: 'Gädda', exact: true }).waitFor()
            for (const name of ['Previous', 'Next'])
              assert.ok(await page.getByRole('button', { name, exact: true }).isDisabled())
            await activate(page.getByRole('button', { name: 'Close', exact: true }))
            await page.getByRole('button', { name: 'Open Fish Compendium' }).waitFor()
            assert.deepEqual(errors, [])
          } finally {
            await context.close()
          }
        })
      }
    } finally {
      await review.close()
    }

    await t.test(
      'production guest menu, empty publications, published RPC shape and absence of drafts from dist',
      async () => {
        const dir = await mkdtemp(join(tmpdir(), 'fish-b2-build-'))
        const service = 'https://catalogue-fixture.invalid'
        let server
        const context = await browser.newContext({ viewport: { width: 1280, height: 850 } })
        try {
          await build({
            envDir: false,
            define: {
              'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(service),
              'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(
                'sb_publishable_b2_offline_fixture'
              ),
            },
            logLevel: 'silent',
            build: { outDir: dir },
          })
          // Search every production file for the actual draft texts and image bytes.
          const drafts = []
          const speciesDir = resolve(process.env.COMPENDIUM_REVIEW_INPUT || 'compendium', 'species')
          for (const name of await readdir(speciesDir)) {
            if (name.endsWith('.json')) {
              const d = JSON.parse(await readFile(resolve(speciesDir, name), 'utf8'))
              if (d.status === 'draft') drafts.push(d)
            }
          }
          const files = await allFiles(dir)
          const excluded = new Set(drafts.flatMap((d) => Object.values(d.assets).map((a) => a.sha256)))
          for (const file of files) {
            const bytes = await readFile(file)
            assert.ok(!excluded.has(sha256(bytes)), file)
            for (const d of drafts)
              if (d.description) assert.ok(!bytes.includes(Buffer.from(d.description)), file)
          }
          server = await preview({
            envDir: false,
            build: { outDir: dir },
            preview: { host: '127.0.0.1', port: 0 },
            logLevel: 'silent',
          })
          const origin = 'http://127.0.0.1:' + server.httpServer.address().port
          const d = sample()
          const row = {
            species_id: 900,
            revision: 1,
            slug: d.slug,
            scientific_name: d.scientificName,
            names: d.names,
            aliases: [],
            regions: d.regions,
            water_types: d.waterTypes,
          }
          const img = {
            ...d.assets.plate,
            path: 'compendium/images/' + sha256(pixels) + '.webp',
            width: 4,
            height: 3,
          }
          const profile = {
            ...row,
            artwork: { desktop: img, mobile: null, focus: [0.5, 0.4] },
            facts: d.facts,
            description: d.description,
            distributionHabitat: d.distributionHabitat,
            sources: d.sources,
            preferredBaits: [],
          }
          let published = false
          const calls = []
          await context.route('**/*', async (route) => {
            const request = route.request(),
              url = new URL(request.url())
            if (url.origin === service) {
              const name = url.pathname.split('/').pop()
              const args = request.postDataJSON()
              calls.push(name)
              let data = null
              if (name === 'list_compendium_species') data = published && args.p_after === 0 ? [row] : []
              if (name === 'get_compendium_profile')
                data = published && args.p_species_id === row.species_id ? profile : null
              return route.fulfill({ json: data, headers: { 'access-control-allow-origin': origin } })
            }
            if (url.origin === origin && url.pathname === '/' + img.path)
              return route.fulfill({ body: pixels, contentType: 'image/webp' })
            if (url.origin !== origin && ['http:', 'https:'].includes(url.protocol)) return route.abort()
            return route.continue()
          })
          context.setDefaultTimeout(12000)
          const page = await context.newPage()
          await page.goto(origin)
          await page.getByRole('button', { name: 'Continue', exact: true }).click()
          await page.getByRole('button', { name: 'Options', exact: true }).click()
          await page.getByLabel('Fish Name Language').selectOption('sv')
          await page.getByRole('dialog', { name: 'Options' }).getByRole('button', { name: 'Close' }).click()
          const launch = page.getByRole('button', { name: 'Fish Compendium', exact: true })
          await launch.click()
          await page.getByText(/No species profiles have been published/).waitFor()
          assert.equal(await page.getByText(/Editorial preview/).count(), 0)
          await page.getByRole('button', { name: 'Close', exact: true }).click()
          published = true
          await launch.click()
          await page.getByRole('button', { name: new RegExp(row.scientific_name) }).click()
          await page.getByRole('heading', { name: d.names.en, exact: true }).waitFor()
          await page.getByText('Synthetic description', { exact: true }).waitFor()
          await page.locator('.fc-habitat img').evaluate((el) => el.decode())
          assert.ok(calls.includes('list_compendium_species') && calls.includes('get_compendium_profile'))
          assert.equal(await page.locator('[data-global-control]').count(), 1)
          await checkCornerControls(page, true)
          await page.keyboard.press('Escape')
          await page.getByRole('dialog', { name: 'Fish Compendium' }).waitFor({ state: 'hidden' })
          await page.waitForFunction(
            () => document.activeElement?.getAttribute('data-menu-item') === 'fish-compendium'
          )
          await page.setViewportSize({ width: 320, height: 568 })
          await page.getByRole('button', { name: 'Open navigation menu' }).click()
          await launch.click()
          await checkCornerControls(page, true)
          await page.getByRole('button', { name: 'Browse Species', exact: true }).click()
          await page.getByRole('button', { name: new RegExp(row.scientific_name) }).click()
          await page.getByRole('heading', { name: d.names.en, exact: true }).waitFor()
          await checkCornerControls(page, true)
          await page.getByRole('button', { name: 'Close', exact: true }).click()
          await page.waitForFunction(
            () => document.activeElement?.getAttribute('aria-label') === 'Open navigation menu'
          )
        } finally {
          await context.close()
          if (server) {
            await new Promise((resolve) => server.httpServer.close(resolve))
          }
          await rm(dir, { recursive: true, force: true })
        }
      }
    )
  } finally {
    await browser.close()
  }
})
