import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PARTICLE_COUNT,
  createParticles,
  drawParticles,
  particleCountForWidth,
  particlePosition,
} from './particles'

function seeded(seed = 7) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

function fakeCtx() {
  const calls = { arc: 0 }
  const ctx = {
    save() {},
    restore() {},
    beginPath() {},
    arc() {
      calls.arc++
    },
    fill() {},
    stroke() {},
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
  } as unknown as CanvasRenderingContext2D
  return { ctx, calls }
}

describe('particles', () => {
  it('halves the count below 768 px', () => {
    expect(particleCountForWidth(768)).toBe(DEFAULT_PARTICLE_COUNT)
    expect(particleCountForWidth(767)).toBe(Math.round(particleCountForWidth(768) / 2))
  })

  it('creates particles inside the canvas', () => {
    const ps = createParticles(800, 600, 50, seeded())
    expect(ps).toHaveLength(50)
    for (const p of ps) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThanOrEqual(800)
      expect(p.y).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeLessThanOrEqual(600)
    }
  })

  it('draws one arc per particle', () => {
    const ps = createParticles(800, 600, 12, seeded())
    const { ctx, calls } = fakeCtx()
    drawParticles(ctx, ps, 1000, 800, 600)
    expect(calls.arc).toBe(12)
  })

  it('is deterministic in time and moves upward', () => {
    const [p] = createParticles(800, 600, 1, seeded())
    expect(particlePosition(p, 5000, 800, 600)).toEqual(particlePosition(p, 5000, 800, 600))
    expect(particlePosition(p, 5000, 800, 600)).not.toEqual(particlePosition(p, 6000, 800, 600))
    const a = particlePosition(p, 0, 800, 600).y
    const b = particlePosition(p, 100, 800, 600).y
    // y decreases unless the particle wrapped from top to bottom.
    expect(b < a || b > 500).toBe(true)
  })
})
