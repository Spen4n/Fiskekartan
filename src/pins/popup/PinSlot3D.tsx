import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import type { PinDesign } from '../../pin-design/types'
import type { PreviewHandle } from '../renderer/PinRenderer'

/**
 * The animated pin of the popup: the existing PinPreview, created through the lazily loaded
 * renderer. One WebGL context per popup; disposed when the popup closes (unmount). The turntable
 * stops under reduced motion. If WebGL is unavailable a text fallback is shown.
 */
export default function PinSlot3D({ design }: { design: PinDesign }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [handle, setHandle] = useState<PreviewHandle | null>(null)
  const [failed, setFailed] = useState(false)
  const reducedMotion = useReducedMotion()
  const initial = useRef({ design, reducedMotion })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    let created: PreviewHandle | null = null
    let disposeRenderer: (() => void) | null = null
    import('../renderer/PinRenderer').then(
      ({ createPinRenderer }) => {
        if (cancelled) return
        const renderer = createPinRenderer()
        disposeRenderer = () => renderer.dispose()
        try {
          created = renderer.renderPreview(canvas, initial.current.design, {
            turntable: !initial.current.reducedMotion,
          })
          setHandle(created)
        } catch (error) {
          console.error('3D pin is unavailable:', error)
          setFailed(true)
        }
      },
      (error) => {
        console.error('3D pin is unavailable:', error)
        if (!cancelled) setFailed(true)
      },
    )
    return () => {
      cancelled = true
      created?.dispose()
      disposeRenderer?.()
      setHandle(null)
    }
  }, [])

  useEffect(() => {
    handle?.update(design, null)
  }, [handle, design])

  useEffect(() => {
    handle?.setTurntable(!reducedMotion)
  }, [handle, reducedMotion])

  if (failed) {
    return (
      <p className="pin-popup__pin-fallback" role="status">
        3D pin unavailable
      </p>
    )
  }
  return <canvas ref={canvasRef} className="pin-popup__canvas" role="img" aria-label="3D pin of the spot's creator. Drag to rotate." />
}
