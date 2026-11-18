/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Task 4.6: email verification, password reset and safe redirects are configured locally.
const toml = readFileSync(`${process.cwd()}/supabase/config.toml`, 'utf8')
const section = (name: string) => {
  const start = toml.indexOf(`[${name}]`)
  const rest = toml.slice(start + name.length + 2)
  const end = rest.search(/^\[/m)
  return end === -1 ? rest : rest.slice(0, end)
}

describe('local Auth configuration', () => {
  it('requires email confirmation and secure password change', () => {
    expect(section('auth.email')).toMatch(/^enable_confirmations = true$/m)
    expect(section('auth.email')).toMatch(/^secure_password_change = true$/m)
  })
  it('redirects only to the local web client and disables anonymous sign-ins', () => {
    expect(section('auth')).toMatch(/^site_url = "http:\/\/localhost:5173"$/m)
    expect(section('auth')).toMatch(/^enable_anonymous_sign_ins = false$/m)
    expect(section('auth')).toMatch(/^enable_signup = true$/m)
  })
  it('enables TOTP MFA for administrators and no image transformation', () => {
    expect(section('auth.mfa.totp')).toMatch(/^enroll_enabled = true$/m)
    expect(section('auth.mfa.totp')).toMatch(/^verify_enabled = true$/m)
    expect(toml).not.toMatch(/^\[storage\.image_transformation\]/m)
  })
})