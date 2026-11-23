/// <reference types="node" />
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// Vitest stubs stylesheet imports in jsdom. Exercise the actual rules from disk.
const css = [
  'src/styles/theme.css',
  'src/components/MainMenuItems.css',
  'src/profile/profile.css',
  'src/pins/popup/pinPopup.css',
  'src/species/species.css',
  'src/pin-creator/PinCreator.css',
].map((path) => readFileSync(path, 'utf8')).join('\n')

/** Exercise the CSS cascade on the same panel and pin surfaces as the views. */
describe('UI theme', () => {
  let sheet: HTMLStyleElement
  let fixture: HTMLElement
  let previousTheme: string | null
  const root = document.documentElement
  const styleOf = (selector: string) => getComputedStyle(fixture.querySelector(selector)!)

  beforeEach(() => {
    previousTheme = root.getAttribute('data-ui-theme')
    root.setAttribute('data-ui-theme', 'undervatten')
    sheet = document.createElement('style')
    sheet.textContent = css
    document.head.append(sheet)
    fixture = document.createElement('div')
    fixture.style.color = 'var(--fk-accent)'
    fixture.innerHTML = `
      <button class="main-menu-items__button"></button>
      <div class="pf-backdrop"><div class="pf"><div class="pf__pin"></div></div></div>
      <div class="pin-popup__backdrop"><div class="pin-popup"><div class="pin-popup__pin"></div></div></div>
      <div class="fish-compendium"></div><div class="pin-creator__preview"></div>`
    document.body.append(fixture)
  })

  afterEach(() => {
    sheet.remove()
    fixture.remove()
    if (previousTheme === null) root.removeAttribute('data-ui-theme')
    else root.setAttribute('data-ui-theme', previousTheme)
  })

  it('applies a single theme accent to the menu, profile and popup', () => {
    const targets = ['.main-menu-items__button', '.pf', '.pin-popup']
    sheet.append(':root[data-ui-theme="test"] { --fk-accent: #196478; }')
    const defaultAccent = getComputedStyle(fixture).color
    for (const target of targets) expect(styleOf(target).borderTopColor).toBe(defaultAccent)
    root.setAttribute('data-ui-theme', 'test')
    for (const target of targets) expect(styleOf(target).borderTopColor).toBe('rgb(25, 100, 120)')
  })

  it('changes the pin stage in each viewer independently of panel art and the scrim', () => {
    const panels = ['.pf', '.pin-popup', '.fish-compendium']
    const stages = ['.pf__pin', '.pin-popup__pin', '.pin-creator__preview']
    const images = (selectors: string[]) => selectors.map((selector) => styleOf(selector).backgroundImage)
    fixture.style.setProperty('--fk-art-profile', 'url("profile.webp")')
    fixture.style.setProperty('--fk-art-popup', 'url("popup.webp")')
    fixture.style.setProperty('--fk-art-compendium', 'url("compendium.webp")')
    const initial = images(panels)
    for (const [index, name] of ['profile', 'popup', 'compendium'].entries()) {
      expect(initial[index]).toContain(name + '.webp')
    }
    const scrim = styleOf('.pf-backdrop').backgroundColor
    fixture.style.setProperty('--fk-art-pin-stage', 'url("pin-only.webp")')
    for (const image of images(stages)) expect(image).toContain('pin-only.webp')
    expect(images(panels)).toEqual(initial)
    expect(styleOf('.pf-backdrop').backgroundColor).toBe(scrim)
  })

  it('sets the profile tint and the outer scrim separately, including a fully clear tint', () => {
    const outer = styleOf('.pf-backdrop').backgroundColor
    const popup = styleOf('.pin-popup__backdrop').backgroundColor
    fixture.style.setProperty('--fk-profile-fill', 'transparent')
    expect(styleOf('.pf').backgroundColor).toBe('rgba(0, 0, 0, 0)')
    expect(styleOf('.pf-backdrop').backgroundColor).toBe(outer)
    fixture.style.setProperty('--fk-profile-scrim', '#123456')
    expect(styleOf('.pf-backdrop').backgroundColor).toBe('rgb(18, 52, 86)')
    expect(styleOf('.pf').backgroundColor).toBe('rgba(0, 0, 0, 0)')
    expect(styleOf('.pin-popup__backdrop').backgroundColor).toBe(popup)
  })

  it('adds an image behind the profile pin and accepts an explicit empty stage in every viewer', () => {
    fixture.style.setProperty('--fk-profile-stage-art', 'url("profile-water.webp")')
    expect(styleOf('.pf__pin').backgroundImage).toContain('profile-water.webp')
    expect(styleOf('.pin-popup__pin').backgroundImage).toBe('none')
    const creatorDefault = styleOf('.pin-creator__preview').backgroundImage
    expect(creatorDefault).toMatch(/^none, radial-gradient\(/)
    fixture.style.setProperty('--fk-art-pin-stage', 'none')
    expect(styleOf('.pf__pin').backgroundImage).toBe('none')
    expect(styleOf('.pin-popup__pin').backgroundImage).toBe('none')
    expect(styleOf('.pin-creator__preview').backgroundImage).toBe(creatorDefault)
  })
})
