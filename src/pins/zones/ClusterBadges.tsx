import type { Map as MapLibreMap } from 'maplibre-gl'
import { longitudeNear } from './mapGrid'
import type { MapZone } from './mapZonesApi'

/** The transparent button covers the 3D cluster and its count; map drags elsewhere
 * still go to MapLibre. Native keyboard activation opens the area immediately. */
export default function ClusterBadges({ map, zones, press, zoom }: {
  map: MapLibreMap; zones: MapZone[]; press(zone: MapZone, keyboard?: boolean): void; zoom(zone: MapZone): void
}) {
  return <>{zones.filter(z => z.total > 1).map(z => {
    const { x, y } = map.project([longitudeNear(z.spot.longitude, map.getCenter().lng), z.spot.latitude])
    return <button type="button" key={z.spot.id} className="zone-badge" style={{left: x, top: y}}
      aria-label={`Fishing area, ${z.total} spots, ${z.spot.name}`}
      onClick={event => press(z, event.detail === 0)} onDoubleClick={event => { event.preventDefault(); zoom(z) }}>
      <span>{z.total.toLocaleString()}</span>
    </button>
  })}</>
}
