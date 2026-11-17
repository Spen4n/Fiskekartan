import { act, render } from '@testing-library/react'
import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BackgroundScene from '../BackgroundScene'

function fakeContext() {
  const gradient = { addColorStop: vi.fn() }
  return {
    save: vi.fn(),
    restore: vi.fn(),
    clearRect: vi.fn(),
    setTransform: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    createLinearGradient: vi.fn(() => gradient),
    globalCompositeOperation: 'source-over',
    fillStyle: '',
  }
}

type Step = { kind: 'toggle'; value: boolean } | { kind: 'tick' }

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  fc.boolean().map((value): Step => ({ kind: 'toggle', value })),
  fc.constant<Step>({ kind: 'tick' }),
)

describe('BackgroundScene reduced-motion property', () => {
  const pending = new Map<number, FrameRequestCallback>()
  let nextId = 1

  beforeEach(() => {
    pending.clear()
    nextId = 1
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      fakeContext() as unknown as CanvasRenderingContext2D,
    )
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextId++
      pending.set(id, cb)
      return id
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      pending.delete(id)
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  // Feature: world-map-foundation, Property 4: Reduced motion disables animation
  // Validates: Requirements 2 AC-3, 3 AC-5, 8 AC-1
  it('has no pending animation frame whenever reducedMotion is true, and one whenever it is false', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.array(stepArb, { minLength: 1, maxLength: 20 }), (initial, steps) => {
        pending.clear()
        let current = initial
        const { rerender, unmount } = render(<BackgroundScene reducedMotion={current} />)
        const check = () => {
          if (current) expect(pending.size).toBe(0)
          else expect(pending.size).toBeGreaterThan(0)
        }
        try {
          check()
          for (const step of steps) {
            if (step.kind === 'toggle') {
              current = step.value
              act(() => {
                rerender(<BackgroundScene reducedMotion={current} />)
              })
            } else {
              const callbacks = [...pending.values()]
              pending.clear()
              act(() => {
                for (const cb of callbacks) cb(16)
              })
            }
            check()
          }
          if (current) expect(pending.size).toBe(0)
        } finally {
          unmount()
        }
      }),
      { numRuns: 50 },
    )
  })
})
