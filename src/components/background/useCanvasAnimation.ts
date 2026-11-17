import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'

export interface FrameInfo {
  width: number
  height: number
}

/** Called once per frame (or once total when reduced motion is on). */
export type DrawFn = (ctx: CanvasRenderingContext2D, timeMs: number, size: FrameInfo) => void

/** Called whenever the canvas is resized so draw functions can rebuild size-dependent state. */
export type ResizeFn = (size: FrameInfo) => void

const MAX_DPR = 2

/**
 * Owns the single animation loop for a canvas. Draw functions are read from a ref,
 * so callers can pass a fresh array each render without restarting the loop.
 *
 * `active = false` stops the loop and keeps the last drawn frame (used while the
 * scene is faded out behind the detailed map). Reduced motion draws one static frame.
 */
export function useCanvasAnimation(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  draws: DrawFn[],
  reducedMotion: boolean,
  onResize?: ResizeFn,
  active = true,
): void {
  const drawsRef = useRef(draws)
  const resizeRef = useRef(onResize)
  useEffect(() => {
    drawsRef.current = draws
    resizeRef.current = onResize
  })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let rafId: number | null = null
    let size: FrameInfo = { width: 0, height: 0 }

    const frame = (timeMs: number) => {
      ctx.clearRect(0, 0, size.width, size.height)
      for (const draw of drawsRef.current) draw(ctx, timeMs, size)
    }

    const loop = (timeMs: number) => {
      frame(timeMs)
      rafId = window.requestAnimationFrame(loop)
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
      const width = canvas.clientWidth || window.innerWidth
      const height = canvas.clientHeight || window.innerHeight
      const pxWidth = Math.round(width * dpr)
      const pxHeight = Math.round(height * dpr)
      // Assigning width/height clears the canvas, so only do it when the size changed.
      // This keeps the last frame visible while the scene fades out.
      if (canvas.width !== pxWidth) canvas.width = pxWidth
      if (canvas.height !== pxHeight) canvas.height = pxHeight
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      size = { width, height }
      resizeRef.current?.(size)
      // In static mode there is no loop, so redraw the single frame after a resize.
      if (reducedMotion) frame(0)
    }

    resize()
    if (!reducedMotion && active) rafId = window.requestAnimationFrame(loop)

    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resize)
      observer.observe(canvas)
    } else {
      window.addEventListener('resize', resize)
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId)
      observer?.disconnect()
      window.removeEventListener('resize', resize)
    }
  }, [canvasRef, reducedMotion, active])
}
