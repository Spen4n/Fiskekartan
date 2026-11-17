export interface Particle {
  /** Base horizontal position, px. */
  x: number
  /** Initial vertical position, px. */
  y: number
  /** Radius in css px. */
  radius: number
  /** Upward drift speed, px per second. */
  speed: number
  /** Horizontal wobble amplitude, px. */
  wobble: number
  /** Wobble phase offset, radians. */
  phase: number
  /** Alpha, 0..1. */
  alpha: number
  /** Larger, soft bubble with a faint rim. */
  bubble: boolean
}

export type Rng = () => number

export const DEFAULT_PARTICLE_COUNT = 36
export const MOBILE_BREAKPOINT = 768

/** Halves the base count (rounded) for viewports narrower than 768 px. */
export function particleCountForWidth(width: number, base: number = DEFAULT_PARTICLE_COUNT): number {
  return width < MOBILE_BREAKPOINT ? Math.round(base / 2) : base
}

export function createParticles(width: number, height: number, count: number, rng: Rng = Math.random): Particle[] {
  const particles: Particle[] = []
  for (let i = 0; i < count; i++) {
    const bubble = rng() < 0.15
    particles.push({
      x: rng() * width,
      y: rng() * height,
      radius: bubble ? 2 + rng() : 1 + rng() * 1.5,
      speed: 4 + rng() * 8,
      wobble: 2 + rng() * 6,
      phase: rng() * Math.PI * 2,
      alpha: bubble ? 0.1 + rng() * 0.1 : 0.12 + rng() * 0.2,
      bubble,
    })
  }
  return particles
}

/** Position at a given time. Deterministic, drifts up and wraps from top to bottom. */
export function particlePosition(p: Particle, timeMs: number, width: number, height: number): { x: number; y: number } {
  const t = timeMs / 1000
  const span = height + p.radius * 2
  const travelled = (((p.y - p.speed * t + p.radius) % span) + span) % span
  const x = p.x + Math.sin(t * 0.5 + p.phase) * p.wobble
  return { x: Math.min(width, Math.max(0, x)), y: travelled - p.radius }
}

export function drawParticles(
  ctx: CanvasRenderingContext2D,
  particles: Particle[],
  timeMs: number,
  width: number,
  height: number,
): void {
  ctx.save()
  for (const p of particles) {
    const { x, y } = particlePosition(p, timeMs, width, height)
    ctx.beginPath()
    ctx.arc(x, y, p.radius, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(190, 240, 235, ${p.alpha})`
    ctx.fill()
    if (p.bubble) {
      ctx.strokeStyle = `rgba(190, 240, 235, ${p.alpha * 1.5})`
      ctx.lineWidth = 0.5
      ctx.stroke()
    }
  }
  ctx.restore()
}
