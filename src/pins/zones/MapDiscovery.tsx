import { useState } from 'react'
import { useAuth } from '../../auth'
import { useMapContext } from '../../components/MapContext'
import { createDefaultMapZonesBackend } from '../../supabase/client'
import { useOwnPins } from '../OwnPinsContext'
import PinLayer from '../layer/PinLayer'
import { useFlatMapMode } from '../layer/flatMapMode'
import { ALL_PINS, PUBLIC_PINS, type MapZonesBackend } from './mapZonesApi'
import { useMapZones } from './useMapZones'

export default function MapDiscovery({ backend: provided }: { backend?: MapZonesBackend | null }) {
  const { status, userId } = useAuth()
  const [configured] = useState(() => provided === undefined ? createDefaultMapZonesBackend() : null)
  const backend = provided === undefined ? configured : provided
  return <AudienceMap key={userId ?? status} backend={backend} signedIn={!!userId} ready={status !== 'loading'} />
}

function AudienceMap({ backend, signedIn, ready }: { backend: MapZonesBackend | null; signedIn: boolean; ready: boolean }) {
  const { map, mapView } = useMapContext()
  const flat = useFlatMapMode(map)
  const { revision } = useOwnPins(false)
  const [filter, setFilter] = useState(signedIn ? ALL_PINS : PUBLIC_PINS)
  const active = flat && mapView && ready
  const { frame, failed, retry } = useMapZones(map, active, backend, filter, revision)
  return <>
    <PinLayer frame={frame} backend={ready ? backend : null} filter={filter} onFilterChange={signedIn ? setFilter : undefined} />
    {active && failed && <p className="zone-error" role="alert">Fishing spots could not be loaded.{' '}
      <button className="pin-panel__button" onClick={retry}>Retry</button></p>}

  </>
}
