import { describe, expect, it } from 'vitest'
import { displayNameForSearchResult } from './searchDisplay'

const base = { nameEn: 'Northern pike' }

describe('displayNameForSearchResult', () => {
  it('uses the matched Swedish name', () => {
    expect(displayNameForSearchResult({ ...base, matchedLang: 'sv', matchedName: 'Gädda' })).toBe('Gädda')
  })
  it('uses the matched English name', () => {
    expect(displayNameForSearchResult({ ...base, matchedLang: 'en', matchedName: 'Northern pike' })).toBe('Northern pike')
  })
  it('uses the matched alias text as headline', () => {
    expect(
      displayNameForSearchResult({ nameEn: 'Garfish', matchedLang: 'sv', matchedName: 'Näbbgädda' }),
    ).toBe('Näbbgädda')
    expect(displayNameForSearchResult({ ...base, matchedLang: 'de', matchedName: 'Hecht' })).toBe('Hecht')
  })
  it('capitalises the first letter of a lowercase alias headline', () => {
    expect(displayNameForSearchResult({ nameEn: 'Garfish', matchedLang: 'sv', matchedName: 'näbbgädda' })).toBe('Näbbgädda')
    expect(displayNameForSearchResult({ nameEn: 'Brown trout', matchedLang: 'sv', matchedName: 'ål' })).toBe('Ål')
  })
  it('never uses the scientific name: a scientific match shows name_en', () => {
    expect(displayNameForSearchResult({ ...base, matchedLang: 'sci', matchedName: null })).toBe('Northern pike')
  })
  it('falls back to name_en when match fields are missing', () => {
    expect(displayNameForSearchResult(base)).toBe('Northern pike')
    expect(displayNameForSearchResult({ ...base, matchedLang: 'de', matchedName: null })).toBe('Northern pike')
  })
})
