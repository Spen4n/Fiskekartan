import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { runPreflight } from '../preflight.mjs'

const GOOD_IGNORE = '.env\n.env.*\n!.env.example\ndist/\nsupabase/.temp\n'

function fixture(files, { git = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'preflight-'))
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
  if (git) {
    execFileSync('git', ['init', '-q'], { cwd: root })
    execFileSync('git', ['add', '-f', '--', ...Object.keys(files)], { cwd: root })
  }
  return root
}
const run = (files, opts, extra) => {
  const root = fixture(files, extra)
  try { return runPreflight({ root, ...opts }) } finally { rmSync(root, { recursive: true, force: true }) }
}

test('clean dist and ignore rules pass', () => {
  const r = run({ '.gitignore': GOOD_IGNORE, 'dist/index.html': '<html></html>', 'dist/assets/a.js': 'fetch("https://abc.supabase.co")' })
  assert.deepEqual(r.errors, [])
})

test('missing dist only warns', () => {
  const r = run({ '.gitignore': GOOD_IGNORE })
  assert.deepEqual(r.errors, [])
  assert.equal(r.warnings.length > 0, true)
})

test('dist with local Supabase URL, review path, service_role, JWT and private catalogue path fails without echoing values', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.c2lnbmF0dXJlMTIzNDU2'
  const r = run({
    '.gitignore': GOOD_IGNORE,
    'dist/assets/a.js': `x="http://127.0.0.1:54321";y="/__compendium_review/";z="service_role";k="${jwt}";p="Fiskekartan-100-privat"`,
  })
  assert.equal(r.errors.length, 4)
  assert.equal(r.warnings.some((w) => w.includes('__compendium_review')), true) // only a warning inside content
  assert.equal(r.errors.some((e) => e.includes(jwt) || e.includes('54321')), false)
})

test('a review path as a dist file name fails', () => {
  const r = run({ '.gitignore': GOOD_IGNORE, 'dist/__compendium_review/index.json': '{}' })
  assert.equal(r.errors.length, 1)
})

test('--require-env checks names and rejects local or non-https URL', () => {
  const files = { '.gitignore': GOOD_IGNORE }
  assert.equal(run(files, { requireEnv: true, env: {} }).errors.length, 2)
  const ok = run(files, { requireEnv: true, env: { VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' } })
  assert.deepEqual(ok.errors, [])
  const local = run(files, { requireEnv: true, env: { VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_PUBLISHABLE_KEY: 'k' } })
  assert.equal(local.errors.length >= 1, true)
})

test('.gitignore must cover .env, dist and supabase/.temp', () => {
  const r = run({ '.gitignore': 'node_modules/\n' })
  assert.equal(r.errors.length, 4)
  const viaSupabaseIgnore = run({ '.gitignore': '.env\n.env.*\ndist/\n', 'supabase/.gitignore': '.temp\n' })
  assert.deepEqual(viaSupabaseIgnore.errors, [])
})

test('tracked files under forbidden paths or tracked env files fail', () => {
  const r = run({
    '.gitignore': GOOD_IGNORE,
    'atlaspackare_fix.patch': 'x',
    'Skargardsrelief_atlaspackare_fix_2026-11-25/a.txt': 'x',
    '.env.production': 'x',
    '.env.example': 'ok',
  }, {}, { git: true })
  assert.equal(r.errors.length, 3)
})
