#!/usr/bin/env node
// Read-only pre-deploy checks (docs/deployment/launch-checklist.md). Never prints secret values.
// Usage: npm run launch:preflight [-- --require-env] [-- --dist <dir>] [-- --root <dir>]
//   --require-env  also verify that the build-time env var NAMES are set in the process env
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REQUIRED_ENV = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY']

// Paths that must never be tracked by Git (owner's untracked items).
export const FORBIDDEN_TRACKED = [
  'Fiskekartan-FL2-omradespopup.patch',
  'Skargardsrelief_atlaspackare_fix_2026-11-25/',
  'atlaspackare_fix.patch',
]

// Rules for built output. Matches are reported by rule name and file only, never by content.
export const DIST_RULES = [
  { name: 'local Supabase URL (localhost / 127.0.0.1 on a 543xx port)', re: /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):543\d\d/ },
  { name: '"service_role"', re: /service_role/ },
  { name: 'Supabase secret key (sb_secret_...)', re: /sb_secret_[A-Za-z0-9_-]{10,}/ },
  { name: 'JWT-looking string', re: /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/ },
  { name: 'private catalogue path or handoff file', re: /Fiskekartan-100-privat|art_och_bildmanifest_100|delivery-lock\.json|Fiskekartan_Agent_Gimp/ },
]

// "__compendium_review" is a route constant in the review reader (src/species/reviewReader.ts). It is dead code in
// production (gated by import.meta.env.DEV) and carries no data, so inside file content it is only a warning.
// A file or folder with this name inside dist would mean review data was copied into the build: an error.
const REVIEW_MARKER = /__compendium_review/

const MAX_SCAN_BYTES = 64 * 1024 * 1024

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* walk(path)
    else if (entry.isFile()) yield path
  }
}

function readLines(path) {
  try { return readFileSync(path, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) } catch { return [] }
}

function checkDist(distDir, result) {
  if (!existsSync(distDir)) {
    result.warnings.push(`dist: ${distDir} does not exist. Run "npm run build" first (see the checklist about build-time env).`)
    return
  }
  const hits = new Map() // rule name -> Set of files
  let scanned = 0
  const reviewConstant = new Set()
  for (const file of walk(distDir)) {
    const rel = file.slice(distDir.length + 1).replaceAll('\\', '/')
    if (REVIEW_MARKER.test(rel)) result.errors.push(`dist contains a compendium review path as a file name: ${rel}`)
    if (statSync(file).size > MAX_SCAN_BYTES) { result.warnings.push(`dist: skipped oversized file ${rel}`); continue }
    const text = readFileSync(file).toString('latin1')
    scanned++
    if (REVIEW_MARKER.test(text)) reviewConstant.add(rel)
    for (const rule of DIST_RULES) {
      if (rule.re.test(text)) {
        if (!hits.has(rule.name)) hits.set(rule.name, new Set())
        hits.get(rule.name).add(file.slice(distDir.length + 1).replaceAll('\\', '/'))
      }
    }
  }
  if (reviewConstant.size) result.warnings.push(`dist: review-reader route constant "__compendium_review" in ${[...reviewConstant].join(', ')} (dead code outside dev mode, no data; expected)`)
  for (const [name, files] of hits) result.errors.push(`dist contains ${name} in: ${[...files].slice(0, 5).join(', ')}${files.size > 5 ? ` (+${files.size - 5} more)` : ''}`)
  result.notes.push(`dist: scanned ${scanned} files`)
}

function checkEnv(env, result) {
  for (const name of REQUIRED_ENV) {
    if (!env[name]) result.errors.push(`env: ${name} is not set in the process environment (build-time variable)`)
  }
  const url = env.VITE_SUPABASE_URL
  if (url && !/^https:\/\//i.test(url)) result.errors.push('env: VITE_SUPABASE_URL is not an https:// URL (local or insecure value)')
  if (url && /^https?:\/\/(localhost|127\.|0\.0\.0\.0)/i.test(url)) result.errors.push('env: VITE_SUPABASE_URL points to this machine')
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (key && /^eyJ/.test(key)) result.warnings.push('env: VITE_SUPABASE_PUBLISHABLE_KEY looks like a JWT (legacy anon key?). Verify it is not a service_role key.')
  if (key && /^sb_secret_/.test(key)) result.errors.push('env: VITE_SUPABASE_PUBLISHABLE_KEY is a secret key')
  if (env.VITE_SUPABASE_SERVICE_ROLE_KEY) result.errors.push('env: VITE_SUPABASE_SERVICE_ROLE_KEY must never exist (it would be bundled into the client)')
}

function checkGitignore(root, result) {
  const rootLines = readLines(join(root, '.gitignore'))
  const supabaseLines = readLines(join(root, 'supabase', '.gitignore'))
  if (!rootLines.length) { result.errors.push('.gitignore: missing or empty'); return }
  const has = (lines, accepted) => lines.some((l) => accepted.includes(l))
  if (!has(rootLines, ['.env', '/.env', '.env*', '.env.*'])) result.errors.push('.gitignore: does not cover .env')
  if (!has(rootLines, ['.env.*', '.env*'])) result.errors.push('.gitignore: does not cover .env.* (e.g. .env.production)')
  if (!has(rootLines, ['dist', 'dist/', '/dist', '/dist/'])) result.errors.push('.gitignore: does not cover dist/')
  const tempOk = has(rootLines, ['supabase/.temp', 'supabase/.temp/', '/supabase/.temp', '/supabase/.temp/', '.temp', '.temp/'])
    || has(supabaseLines, ['.temp', '.temp/', '/.temp'])
  if (!tempOk) result.errors.push('.gitignore: does not cover supabase/.temp')
}

function checkTracked(root, result) {
  let tracked
  try {
    tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\0').filter(Boolean)
  } catch {
    result.warnings.push('git: not a Git work tree, tracked-file checks skipped')
    return
  }
  for (const path of FORBIDDEN_TRACKED) {
    const bad = tracked.filter((f) => (path.endsWith('/') ? f.startsWith(path) : f === path))
    if (bad.length) result.errors.push(`git: ${bad.length} tracked file(s) under forbidden path ${path}`)
  }
  for (const f of tracked) {
    if (/(^|\/)\.env($|\.)/.test(f) && !/\.example$/.test(f)) result.errors.push(`git: env file is tracked: ${f}`)
    if (/^dist\//.test(f)) result.errors.push(`git: build output is tracked: ${f}`)
  }
}

/** Runs all checks. Returns { errors, warnings, notes }. */
export function runPreflight({ root = process.cwd(), dist = 'dist', requireEnv = false, env = process.env } = {}) {
  const result = { errors: [], warnings: [], notes: [] }
  const rootDir = resolve(root)
  checkDist(resolve(rootDir, dist), result)
  if (requireEnv) checkEnv(env, result)
  checkGitignore(rootDir, result)
  checkTracked(rootDir, result)
  return result
}

function main() {
  const args = process.argv.slice(2)
  const value = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined }
  const result = runPreflight({ root: value('--root') ?? process.cwd(), dist: value('--dist') ?? 'dist', requireEnv: args.includes('--require-env') })
  for (const n of result.notes) console.log(`note:  ${n}`)
  for (const w of result.warnings) console.warn(`WARN:  ${w}`)
  for (const e of result.errors) console.error(`FAIL:  ${e}`)
  if (result.errors.length) {
    console.error(`launch:preflight: ${result.errors.length} problem(s). Do not upload this dist.`)
    process.exit(1)
  }
  console.log('launch:preflight: OK' + (result.warnings.length ? ` (${result.warnings.length} warning(s))` : ''))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
