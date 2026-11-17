import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BackgroundScene from '../BackgroundScene'
import { createRays, drawRays } from './lightRays'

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

describe('createRays', () => {
  it('returns a few rays positioned within the canvas width', () => {
    const rays = createRays(1200, 800)
    expect(rays.length).toBeGreaterThan(0)
    for (const ray of rays) {
      expect(ray.x).toBeGreaterThanOrEqual(0)
      expect(ray.x).toBeLessThanOrEqual(1200)
    }
  })
})

describe('drawRays', () => {
  it('draws one gradient fill per ray', () => {
    const ctx = fakeContext()
    const rays = createRays(1000, 600)
    drawRays(ctx as unknown as CanvasRenderingContext2D, rays, 1234)
    expect(ctx.fill).toHaveBeenCalledTimes(rays.length)
  })
})

describe('BackgroundScene light-ray animation', () => {
  let ctx: ReturnType<typeof fakeContext>
  let rafSpy: ReturnType<typeof vi.spyOn>
  let cancelSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    ctx = fakeContext()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    )
    rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 42)
    cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('draws one static frame and never requests animation frames when reducedMotion is true', () => {
    render(<BackgroundScene reducedMotion />)
    expect(rafSpy).not.toHaveBeenCalled()
    expect(ctx.fill).toHaveBeenCalled()
  })

  it('requests animation frames and cancels them on unmount when reducedMotion is false', () => {
    const { unmount } = render(<BackgroundScene reducedMotion={false} />)
    expect(rafSpy).toHaveBeenCalled()
    unmount()
    expect(cancelSpy).toHaveBeenCalledWith(42)
  })
})
