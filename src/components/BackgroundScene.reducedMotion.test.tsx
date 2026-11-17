import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BackgroundScene from './BackgroundScene'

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

describe('BackgroundScene reduced motion', () => {
  let ctx: ReturnType<typeof fakeContext>
  let rafSpy: ReturnType<typeof vi.spyOn>
  let cancelSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    ctx = fakeContext()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    )
    rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 7)
    cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('runs no animation loop, draws a static frame and pauses all fish', () => {
    const { container } = render(<BackgroundScene reducedMotion />)
    expect(rafSpy).not.toHaveBeenCalled()
    expect(ctx.clearRect).toHaveBeenCalled()
    expect(ctx.fill).toHaveBeenCalled()
    const fish = container.querySelectorAll('[data-fish]')
    expect(fish.length).toBeGreaterThan(0)
    for (const f of fish) {
      expect(f.getAttribute('data-reduced-motion')).toBe('true')
      expect(f.classList.contains('fish-silhouette--paused')).toBe(true)
    }
  })

  it('cancels the pending frame when switching to reduced motion and requests no more', () => {
    const { rerender, container } = render(<BackgroundScene reducedMotion={false} />)
    expect(rafSpy).toHaveBeenCalled()
    rafSpy.mockClear()
    rerender(<BackgroundScene reducedMotion />)
    expect(cancelSpy).toHaveBeenCalledWith(7)
    expect(rafSpy).not.toHaveBeenCalled()
    for (const f of container.querySelectorAll('[data-fish]')) {
      expect(f.classList.contains('fish-silhouette--paused')).toBe(true)
    }
  })

  it('starts the loop and unpauses fish when switching back to motion', () => {
    const { rerender, container } = render(<BackgroundScene reducedMotion />)
    expect(rafSpy).not.toHaveBeenCalled()
    rerender(<BackgroundScene reducedMotion={false} />)
    expect(rafSpy).toHaveBeenCalled()
    for (const f of container.querySelectorAll('[data-fish]')) {
      expect(f.classList.contains('fish-silhouette--paused')).toBe(false)
    }
  })
})
