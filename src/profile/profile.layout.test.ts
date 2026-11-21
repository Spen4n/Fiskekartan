/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// jsdom does no layout, so the real behaviour (the pin column not growing with the list) must be
// checked by eye. These tests only guard the CSS rules that prevent the size feedback loop.
const css = readFileSync(`${process.cwd()}/src/profile/profile.css`, 'utf8')
const rule = (selector: string) => {
  const match = css.match(new RegExp(`^${selector.replace(/[.\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm'))
  return match ? match[1] : ''
}

describe('profile pin slot layout', () => {
  it('gives the pin box a stable height that does not stretch with the list', () => {
    const pin = rule('.pf__pin')
    expect(pin).toMatch(/align-self:\s*start/)
    expect(pin).toMatch(/height:\s*var\(--pf-pin-height\)/)
    expect(pin).not.toMatch(/stretch/)
  })

  it('takes the canvas out of flow so its pixel size cannot grow the column', () => {
    const canvas = rule('.pf__pin canvas')
    expect(canvas).toMatch(/position:\s*absolute/)
    expect(canvas).not.toMatch(/min-height/)
  })
})
