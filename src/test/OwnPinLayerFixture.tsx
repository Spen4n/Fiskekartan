import { useMemo } from 'react'
import { FLOTET_V1 } from '../pin-design/defaults'
import { useOwnPins } from '../pins/OwnPinsContext'
import PinLayer from '../pins/layer/PinLayer'
import { ALL_PINS } from '../pins/zones/mapZonesApi'
import type { ZoneFrame } from '../pins/zones/useMapZones'

/** Existing pin-card/creation tests inject known singletons. MapDiscovery tests
 * exercise the normal viewport, audience, RPC, ranking and cluster entry point. */
export default function OwnPinLayerFixture() {
  const { pins } = useOwnPins()
  const frame = useMemo<ZoneFrame>(() => ({ cells: [], zones: pins.map((pin, zone) => ({
    zone, total: 1, spot: { ...pin, design: FLOTET_V1, isOwn: true, creator: null, popularity: 0 },
  })) }), [pins])
  return <PinLayer frame={frame} backend={null} filter={ALL_PINS} />
}
