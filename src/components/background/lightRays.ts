export interface Ray {
  /** Horizontal position of the ray origin at the top edge, in px. */
  x: number
  /** Half-width of the ray at its widest point, in px. */
  width: number
  /** Lean of the ray in px of horizontal travel over the ray length. */
  skew: number
  /** Ray length in px. */
  length: number
  /** Base alpha, 0..1. */
  alpha: number
  /** Phase offset for the gentle sway/pulse, radians. */
  phase: number
  /** Animation speed, radians per second. */
  speed: number
}

export type Rng = () => number

const RAY_COUNT = 6

export function createRays(width: number, height: number, rng: Rng = Math.random): Ray[] {
  const rays: Ray[] = []
  for (let i = 0; i < RAY_COUNT; i++) {
    // Spread across the middle of the viewport, jittered inside each slot.
    const slot = (i + 0.15 + rng() * 0.7) / RAY_COUNT
    const x = Math.min(width, Math.max(0, width * (0.2 + slot * 0.6)))
    rays.push({
      x,
      width: width * (0.03 + rng() * 0.04),
      skew: (rng() - 0.5) * width * 0.12,
      length: height * (0.55 + rng() * 0.3),
      alpha: 0.05 + rng() * 0.07,
      phase: rng() * Math.PI * 2,
      speed: 0.15 + rng() * 0.2,
    })
  }
  return rays
}

export function drawRays(ctx: CanvasRenderingContext2D, rays: Ray[], timeMs: number): void {
  const t = timeMs / 1000
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  for (const ray of rays) {
    const wave = Math.sin(t * ray.speed + ray.phase)
    const sway = wave * ray.width * 0.6
    const pulse = 0.75 + 0.25 * Math.sin(t * ray.speed * 1.3 + ray.phase * 2)
    const topX = ray.x + sway
    const bottomX = topX + ray.skew
    const grad = ctx.createLinearGradient(topX, 0, bottomX, ray.length)
    grad.addColorStop(0, `rgba(60, 220, 180, ${ray.alpha * pulse})`)
    grad.addColorStop(0.5, `rgba(30, 150, 140, ${ray.alpha * pulse * 0.45})`)
    grad.addColorStop(1, 'rgba(16, 90, 100, 0)')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.moveTo(topX - ray.width * 0.3, 0)
    ctx.lineTo(topX + ray.width * 0.3, 0)
    ctx.lineTo(bottomX + ray.width, ray.length)
    ctx.lineTo(bottomX - ray.width, ray.length)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}
