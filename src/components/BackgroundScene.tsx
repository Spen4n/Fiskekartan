import { useCallback, useMemo, useRef } from 'react'
import type { CSSProperties } from 'react'
import FishSilhouettes from './background/FishSilhouettes'
import { createRays, drawRays } from './background/lightRays'
import type { Ray } from './background/lightRays'
import { createParticles, drawParticles, particleCountForWidth } from './background/particles'
import type { Particle } from './background/particles'
import { useCanvasAnimation } from './background/useCanvasAnimation'
import type { DrawFn } from './background/useCanvasAnimation'

export interface BackgroundSceneProps {
  reducedMotion: boolean
}

const NAVY = '#050d1a'
const TEAL = '#0a2a3a'

const rootStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 0,
  pointerEvents: 'none',
  overflow: 'hidden',
  backgroundColor: NAVY,
  backgroundImage: [
    // Edge vignette
    'radial-gradient(ellipse at 50% 50%, rgba(5, 13, 26, 0) 55%, rgba(5, 13, 26, 0.65) 100%)',
    // Light from above, top centre
    'radial-gradient(ellipse at 50% 0%, rgba(16, 72, 74, 0.55) 0%, rgba(10, 42, 58, 0) 60%)',
    // Vertical base
    `linear-gradient(to bottom, ${NAVY} 0%, ${TEAL} 100%)`,
  ].join(', '),
}

const layerStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
}

const canvasStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  pointerEvents: 'none',
}

function BackgroundScene({ reducedMotion }: BackgroundSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const raysRef = useRef<Ray[]>([])
  const drawLightRays = useCallback<DrawFn>((ctx, timeMs) => drawRays(ctx, raysRef.current, timeMs), [])
  const particlesRef = useRef<Particle[]>([])
  const drawBubbles = useCallback<DrawFn>(
    (ctx, timeMs, size) => drawParticles(ctx, particlesRef.current, timeMs, size.width, size.height),
    [],
  )
  const draws = useMemo(() => [drawLightRays, drawBubbles], [drawLightRays, drawBubbles])
  const onResize = useCallback((size: { width: number; height: number }) => {
    raysRef.current = createRays(size.width, size.height)
    particlesRef.current = createParticles(size.width, size.height, particleCountForWidth(size.width))
  }, [])
  useCanvasAnimation(canvasRef, draws, reducedMotion, onResize)

  return (
    <div
      aria-hidden="true"
      data-testid="background-scene"
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      style={rootStyle}
    >
      <div data-testid="background-scene-layers" style={layerStyle}>
        {/* Fish sit between the gradient and the canvas so rays and bubbles draw over them. */}
        <FishSilhouettes reducedMotion={reducedMotion} />
        <canvas ref={canvasRef} aria-hidden="true" data-testid="background-canvas" style={canvasStyle} />
      </div>
    </div>
  )
}

export default BackgroundScene
