import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../auth'
import { useViewOnMap } from '../../map/MapNavigationContext'
import { useOwnPins } from '../OwnPinsContext'
import { usePinPopup } from '../popup/PinPopupContext'
import PinSlot3D from '../popup/PinSlot3D'
import FavouriteAction from './FavouriteAction'
import { useFavourites } from './FavouritesContext'
import type { FavouritePage } from './favouritesApi'

export default function FavouritesPanel() {
  const { userId } = useAuth()
  const { listOpen } = useFavourites()
  const { revision } = useOwnPins(false)
  return userId && listOpen ? <List key={userId} revision={revision} /> : null
}

function List({ revision }: { revision: number }) {
  const { backend, closeList } = useFavourites()
  const { openPinPopup } = usePinPopup()
  const { available, viewOnMap } = useViewOnMap()
  const [cursors, setCursors] = useState<(string | null)[]>([null])
  const after = cursors[cursors.length - 1]
  const [attempt, setAttempt] = useState(0)
  const request = useMemo(() => ({ after, attempt, revision }), [after, attempt, revision])
  const [result, setResult] = useState<{ request: typeof request; page: FavouritePage | null } | null>(null)
  const page = result?.request === request ? result.page : undefined
  const failed = page === null
  const [selected, setSelected] = useState<string | null>(null)
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const opener = document.activeElement
    close.current?.focus()
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus() }
  }, [])
  useEffect(() => {
    if (!backend) return
    const controller = new AbortController()
    backend.list(request.after, controller.signal).then(page => {
      if (!controller.signal.aborted) {
        setResult({ request, page })
        setSelected(id => page.spots.some(p => p.id === id) ? id : page.spots[0]?.id ?? null)
      }
    }, () => { if (!controller.signal.aborted) setResult({ request, page: null }) })
    return () => controller.abort()
  }, [backend, request])
  const spot = page?.spots.find(p => p.id === selected)
  return <section className="pin-panel favourites-panel" role="dialog" aria-labelledby="favourites-heading" onKeyDown={e => {
    if (e.key === 'Escape') { e.stopPropagation(); closeList() }
  }}>
    <button className="pin-panel__button zone-panel__close" type="button" ref={close} onClick={closeList}>Close</button>
    <h2 className="pin-panel__title" id="favourites-heading">My Favourites</h2>
    {!backend || failed ? <div role="alert">Your favourites could not be loaded. {backend &&
      <button className="pin-panel__button" type="button" onClick={() => setAttempt(n => n + 1)}>Try again</button>}</div> :
      !page ? <p role="status">Loading favourites…</p> : <>
        {spot ? <>
          <div className="zone-panel__leader">
            <div className="zone-panel__model"><PinSlot3D design={spot.design} /></div>
            <div><strong>{spot.name}</strong><p>{spot.type === 'favorite' ? 'Private saved copy' : 'Your ' + spot.visibility + ' spot'}</p></div>
          </div>
          <div className="favourites-panel__actions">
            <button type="button" className="pin-panel__button" onClick={() => { closeList(); openPinPopup(spot.id) }}>Open fishing spot</button>
            {available && <button type="button" className="pin-panel__button" onClick={() => {
              closeList(); viewOnMap({ latitude: spot.latitude, longitude: spot.longitude, pinId: spot.id })
            }}>View on map</button>}
            <FavouriteAction key={spot.id} pinId={spot.id} kind={spot.type === 'favorite' ? 'copy' : 'own'} listed />
          </div>
          <ul className="pin-list" aria-label="Saved fishing spots">{page.spots.map(p => <li key={p.id}>
            <button type="button" className="pin-list__item" aria-pressed={p.id === selected} onClick={() => setSelected(p.id)}>{p.name}</button>
          </li>)}</ul>
        </> : <p>{after ? 'There are no more favourites on this page.' : 'You haven’t saved any favourites yet.'}</p>}
      </>}
    <div className="pin-form__actions">
      {after && <button className="pin-panel__button" type="button" onClick={() => setCursors(xs => xs.slice(0,-1))}>Previous</button>}
      {page?.next && <button className="pin-panel__button" type="button" onClick={() => setCursors(xs => [...xs, page.next])}>Next</button>}
    </div>
  </section>
}
