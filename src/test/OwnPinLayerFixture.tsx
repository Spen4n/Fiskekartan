import { useMemo } from 'react'
import { FLOTET_V1 } from '../pin-design/defaults'
import { useOwnPins } from '../pins/OwnPinsContext'
import PinLayer from '../pins/layer/PinLayer'
import { ALL_PINS, type MapZonesBackend } from '../pins/zones/mapZonesApi'
import type { ZoneFrame } from '../pins/zones/useMapZones'

/** Existing pin-card/creation tests inject known singletons. MapDiscovery tests
 * exercise the normal viewport, audience, RPC, ranking and cluster entry point. */
export default function OwnPinLayerFixture() {
  const { pins } = useOwnPins()
  const frame = useMemo<ZoneFrame>(() => ({ cells: [], zones: pins.map((pin, zone) => ({
    zone, total: 1, spot: { ...pin, design: FLOTET_V1, isOwn: true, creator: null, popularity: 0 },
  })) }), [pins])
  const backend = useMemo<MapZonesBackend>(() => ({
    list: async () => frame.zones,
    detail: async (_cells, _filter, zone) => {
      const leader = frame.zones[zone]?.spot ?? null
      return { total: leader ? 1 : 0, leader, spots: [], species: [], next: null }
    },
  }), [frame])
  return <PinLayer frame={frame} backend={backend} filter={ALL_PINS} />
}
