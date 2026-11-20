import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '../hooks/useReducedMotion'
import type { PinDesign } from '../pin-design/types'
import type { PreviewHandle } from '../pins/renderer/PinRenderer'

export interface PinPreviewCanvasProps {
  design: PinDesign
  /** Index (bottom to top) of the layer to outline, or null. */
  selected: number | null
  /** Called when the user taps a shape in the preview (not after a drag). */
  onSelectLayer?: (index: number) => void
}

/**
 * Rotatable 3D preview. The renderer (and Three.js) is loaded on first use, like the map pins. If
 * WebGL is unavailable a text fallback replaces the canvas; the editor itself keeps working.
 */
export default function PinPreviewCanvas({ design, selected, onSelectLayer }: PinPreviewCanvasProps) {
  // The renderer is created once; it calls the latest callback through this ref.
  const onSelectRef = useRef(onSelectLayer)
  useEffect(() => {
    onSelectRef.current = onSelectLayer
  }, [onSelectLayer])
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [handle, setHandle] = useState<PreviewHandle | null>(null)
  const [failed, setFailed] = useState(false)
  const reducedMotion = useReducedMotion()
  // The first frame uses the design at mount; later changes go through handle.update.
  const initial = useRef({ design, reducedMotion })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    let created: PreviewHandle | null = null
    let disposeRenderer: (() => void) | null = null
    import('../pins/renderer/PinRenderer').then(
      ({ createPinRenderer }) => {
        if (cancelled) return
        const renderer = createPinRenderer()
        disposeRenderer = () => renderer.dispose()
        try {
          created = renderer.renderPreview(canvas, initial.current.design, {
            turntable: !initial.current.reducedMotion,
            onSelectLayer: (index) => onSelectRef.current?.(index),
          })
          setHandle(created)
        } catch (error) {
          console.error('3D preview is unavailable:', error)
          setFailed(true)
        }
      },
      (error) => {
        console.error('3D preview is unavailable:', error)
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
    handle?.update(design, selected)
  }, [handle, design, selected])

  useEffect(() => {
    handle?.setTurntable(!reducedMotion)
  }, [handle, reducedMotion])

  if (failed) {
    return (
      <p className="pin-creator__preview-fallback" role="status">
        3D preview unavailable
      </p>
    )
  }
  return (
    <canvas
      ref={canvasRef}
      className="pin-creator__canvas"
      role="img"
      aria-label="3D preview of your pin. Drag to rotate."
    />
  )
}
