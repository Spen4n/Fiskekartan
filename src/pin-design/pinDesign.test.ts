/// <reference types="node" />
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { FLOTET_V1, PALETTE_V1, parsePinDesign, serializePinDesign, validatePinDesign } from './index.ts'
import { invalidDesignArb, validDesignArb } from './arbitraries.ts'

const fixtureDir = `${process.cwd()}/src/pin-design/fixtures`
const fixtures = (kind: 'valid' | 'invalid') =>
  readdirSync(`${fixtureDir}/${kind}`).map((f) => [f, JSON.parse(readFileSync(`${fixtureDir}/${kind}/${f}`, 'utf8'))] as const)

describe('pin design validation', () => {
  // Feature: accounts-and-pins, Property 1: Pin design validation accepts exactly valid designs
  // Validates: Requirements 6.1, 6.2, 6.3, 6.4
  it('Property 1: accepts every valid design and rejects every single-rule violation', () => {
    fc.assert(fc.property(validDesignArb, (d) => validatePinDesign(d).ok), { numRuns: 300 })
    fc.assert(fc.property(invalidDesignArb, (d) => !validatePinDesign(d).ok), { numRuns: 500 })
  })

  // Feature: accounts-and-pins, Property 3: Pin design round trip (serialise and parse)
  // Validates: Requirements 6.11
  it('Property 3: serialise then parse gives an equal design', () => {
    fc.assert(
      fc.property(validDesignArb, (d) => {
        const parsed = parsePinDesign(serializePinDesign(d))
        expect(parsed).toEqual({ ok: true, value: d })
      }),
      { numRuns: 300 },
    )
  })

  it.each(fixtures('valid'))('accepts the shared valid fixture %s', (_f, value) => {
    expect(validatePinDesign(value).ok).toBe(true)
  })

  it.each(fixtures('invalid'))('rejects the shared invalid fixture %s', (_f, value) => {
    expect(validatePinDesign(value).ok).toBe(false)
  })

  it('rejects malformed JSON text', () => {
    expect(parsePinDesign('{').ok).toBe(false)
  })
})

describe('palette v1 and Flötet', () => {
  it('keeps the 48 palette v1 colours in released order (checksum)', () => {
    expect(PALETTE_V1).toHaveLength(48)
    expect(PALETTE_V1.every((c) => /^#[0-9A-F]{6}$/.test(c))).toBe(true)
    const checksum = createHash('sha256').update(PALETTE_V1.join(',')).digest('hex')
    expect(checksum).toBe('e2d0c7ea70aca28c37893a1288e0417d8dea05f85048966f73005c48bbf7b582')
  })

  it('has the colours Flötet relies on', () => {
    expect([PALETTE_V1[0], PALETTE_V1[9], PALETTE_V1[15]]).toEqual(['#FFFFFF', '#DC2626', '#FACC15'])
  })

  it('Flötet validates and has gapAbove 0 on all three shapes', () => {
    expect(validatePinDesign(FLOTET_V1).ok).toBe(true)
    expect(FLOTET_V1.shapes.map((s) => [s.shape, s.size, s.color, s.rotX, s.rotY, s.gapAbove])).toEqual([
      ['cone', 'M', 0, 180, 0, 0],
      ['sphere', 'M', 9, 0, 0, 0],
      ['cylinder', 'S', 15, 0, 0, 0],
    ])
  })

  it('matches the shared flotet fixture', () => {
    expect(fixtures('valid').find(([f]) => f === 'flotet.json')?.[1]).toEqual(FLOTET_V1)
  })
})