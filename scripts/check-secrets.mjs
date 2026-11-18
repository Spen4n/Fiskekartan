#!/usr/bin/env node
// Fails when a Git-tracked file contains a server-side secret (Requirement 1.4, 1.5).
// Usage: npm run check:secrets
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)
const findings = []

const SECRET_NAMES = /\b(SUPABASE_SERVICE_ROLE_KEY|SERVICE_ROLE_KEY|TURNSTILE_SECRET|REPORT_IP_SALT)[ \t]*[=:][ \t]*['"]?([^\s'"#,]{8,})/g
const SUPABASE_SECRET_KEY = /\bsb_secret_[A-Za-z0-9_-]{10,}/g
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}/g

for (const file of files) {
  let text
  try { text = readFileSync(file, 'utf8') } catch { continue }
  if (text.includes('\u0000')) continue // binary
  for (const m of text.matchAll(SECRET_NAMES)) findings.push(`${file}: value assigned to ${m[1]}`)
  for (const _ of text.matchAll(SUPABASE_SECRET_KEY)) findings.push(`${file}: Supabase secret key (sb_secret_...)`)
  for (const m of text.matchAll(JWT)) {
    try {
      const payload = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'))
      if (payload.role === 'service_role') findings.push(`${file}: service_role JWT`)
    } catch { /* not a JWT */ }
  }
}

if (findings.length) {
  console.error('Secrets found in tracked files:\n' + findings.map((f) => '  ' + f).join('\n'))
  process.exit(1)
}
console.log(`check:secrets: ${files.length} tracked files, no secrets found`)