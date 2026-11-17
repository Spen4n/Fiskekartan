import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BackgroundScene, { SCENE_FADE_MS } from './BackgroundScene'

// The underwater scene belongs to the globe/main menu only (Checkpoint 2 redesign, P1):
// in Map_View it fades out and its animation loop stops.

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

describe('BackgroundScene hidden in Map_View', () => {
  let ctx: ReturnType<typeof fakeContext>
  let rafSpy: ReturnType<typeof vi.spyOn>
  let cancelSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    ctx = fakeContext()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    )
    rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 11)
    cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('is fully visible with a fade transition while the main menu is shown', () => {
    render(<BackgroundScene reducedMotion={false} hidden={false} />)
    const root = screen.getByTestId('background-scene')
    expect(root.getAttribute('data-hidden')).toBe('false')
    expect(root.style.opacity).toBe('1')
    expect(root.style.transition).toBe(`opacity ${SCENE_FADE_MS}ms ease-in-out`)
    expect(rafSpy).toHaveBeenCalled()
  })

  it('fades out and stops the animation loop when hidden', () => {
    const { rerender, container } = render(<BackgroundScene reducedMotion={false} hidden={false} />)
    rafSpy.mockClear()
    const clearsBefore = ctx.clearRect.mock.calls.length
    rerender(<BackgroundScene reducedMotion={false} hidden />)
    const root = screen.getByTestId('background-scene')
    expect(root.getAttribute('data-hidden')).toBe('true')
    expect(root.style.opacity).toBe('0')
    expect(cancelSpy).toHaveBeenCalledWith(11)
    expect(rafSpy).not.toHaveBeenCalled()
    // The last frame is kept (no clear/redraw) so it can fade out smoothly.
    expect(ctx.clearRect.mock.calls.length).toBe(clearsBefore)
    for (const f of container.querySelectorAll('[data-fish]')) {
      expect(f.classList.contains('fish-silhouette--paused')).toBe(true)
      // Hiding is not a reduced-motion preference.
      expect(f.getAttribute('data-reduced-motion')).toBe('false')
    }
  })

  it('restarts the loop and unpauses the fish when the main menu returns', () => {
    const { rerender, container } = render(<BackgroundScene reducedMotion={false} hidden />)
    expect(rafSpy).not.toHaveBeenCalled()
    rerender(<BackgroundScene reducedMotion={false} hidden={false} />)
    expect(rafSpy).toHaveBeenCalled()
    expect(screen.getByTestId('background-scene').style.opacity).toBe('1')
    for (const f of container.querySelectorAll('[data-fish]')) {
      expect(f.classList.contains('fish-silhouette--paused')).toBe(false)
    }
  })

  it('switches without a fade under reduced motion and never animates', () => {
    const { rerender } = render(<BackgroundScene reducedMotion hidden={false} />)
    rerender(<BackgroundScene reducedMotion hidden />)
    const root = screen.getByTestId('background-scene')
    expect(root.style.transition).toBe('none')
    expect(root.style.opacity).toBe('0')
    expect(rafSpy).not.toHaveBeenCalled()
  })
})