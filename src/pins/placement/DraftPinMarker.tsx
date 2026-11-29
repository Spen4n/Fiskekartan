import { useLayoutEffect, useState } from 'react'
import { Marker, type Map as MapLibreMap } from 'maplibre-gl'
import { normalizePosition } from '../forms/validation'
import type { Draft } from './usePinPlacement'

interface Props {
  map: MapLibreMap
  position: Draft
  onDragStart(): void
  onPosition(position: Draft): void
}

/** A local editing handle, independent of the zone representatives and their Three.js hit targets. */
export default function DraftPinMarker({ map, position, onDragStart, onPosition }: Props) {
  const { latitude, longitude } = position
  const [marker] = useState(() => new Marker({ color: '#f0ce85', draggable: true, className: 'pin-draft-marker' }))
  useLayoutEffect(() => {
    marker.setLngLat([longitude, latitude])
  }, [marker, latitude, longitude])

  useLayoutEffect(() => {
    marker.addTo(map)
    marker.getElement().setAttribute('aria-label', 'Unsaved fishing spot')
    const drop = () => {
      const { lng, lat } = marker.getLngLat()
      onPosition(normalizePosition(lng, lat))
    }
    marker.on('dragstart', onDragStart)
    marker.on('dragend', drop)
    return () => {
      marker.off('dragstart', onDragStart)
      marker.off('dragend', drop)
      marker.remove()
    }
  }, [map, marker, onDragStart, onPosition])
  return null
}
