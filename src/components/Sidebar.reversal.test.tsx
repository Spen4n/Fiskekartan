/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { act, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Sidebar from './Sidebar'

vi.mock('./Sidebar.css', () => ({}))

const sidebarCss = readFileSync(`${process.cwd()}/src/components/Sidebar.css`, 'utf8')

function expectState(aside: HTMLElement, mapView: boolean) {
  expect(aside.getAttribute('data-map-view')).toBe(mapView ? 'true' : 'false')
  expect(aside.getAttribute('aria-hidden')).toBe(mapView ? 'true' : null)
  expect(aside.hasAttribute('inert')).toBe(mapView)
}

function renderSidebar(initial: boolean) {
  const utils = render(<Sidebar mapView={initial} reducedMotion={false} />)
  const aside = utils.container.querySelector('aside')!
  const set = (v: boolean) =>
    utils.rerender(<Sidebar mapView={v} reducedMotion={false} />)
  return { aside, set }
}

describe('Sidebar reversal (Requirement 5 AC-6)', () => {
  it('ends visible after false -> true -> false in one act', () => {
    const { aside, set } = renderSidebar(false)
    act(() => {
      set(true)
      set(false)
    })
    expectState(aside, false)
  })

  it('ends hidden after true -> false -> true in one act', () => {
    const { aside, set } = renderSidebar(true)
    act(() => {
      set(false)
      set(true)
    })
    expectState(aside, true)
  })

  it('matches the final value after many rapid toggles', () => {
    for (const final of [false, true]) {
      const { aside, set } = renderSidebar(!final)
      act(() => {
        for (let i = 0; i < 21; i++) set(i % 2 === 0 ? final : !final)
        set(final)
      })
      expectState(aside, final)
    }
  })

  it('CSS maps the markers to the transform and transitions transform', () => {
    const hidden = /\.sidebar\[data-map-view='true'\]\s*\{([^}]*)\}/.exec(sidebarCss)
    expect(hidden).not.toBeNull()
    expect(hidden![1]).toContain('translateX(-100%)')

    const base = /\.sidebar\s*\{([^}]*)\}/.exec(sidebarCss)!
    expect(base[1]).toMatch(/transform:\s*translateX\(0\)/)
    expect(base[1]).toMatch(/transition:\s*transform\s+400ms/)
    expect(base[1]).not.toContain('-100%')
  })
})
