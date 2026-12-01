import { useFishLanguage, registerName } from '../../species/fishLanguage'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { PinImagesBackend, Species } from '../../supabase/backend'
import { useSpeciesBackend } from '../../species/SpeciesContext'
import { usePinImagesBackend } from '../gallery/PinImagesContext'
import type { PinHit } from '../renderer/PinRenderer'
import type { MapZone, MapZonesBackend, ZonePage } from '../zones/mapZonesApi'
import type { ZoneFrame } from '../zones/useMapZones'
import { positionHoverCard } from './hoverLayout'
import './mapHover.css'

interface Props {
  map: MapLibreMap
  hit: PinHit | null
  zone?: MapZone
  frame: ZoneFrame
  backend: MapZonesBackend
  filter: number
}

type SignPhoto = (imageId: string) => Promise<string | undefined>

/** Cache only the signing work. Each opening must still read today's authorized slots and area. */
function photoSigner(images: PinImagesBackend | null): SignPhoto {
  const urls = new Map<string, { expires: number; promise: Promise<string | undefined> }>()
  return id => {
    if (!images) return Promise.resolve(undefined)
    const cached = urls.get(id)
    if (cached && cached.expires > Date.now()) return cached.promise
    if (!cached && urls.size >= 32) urls.delete(urls.keys().next().value!)
    const promise = images.getImageUrls([id]).then(result => result.error ? undefined : result.urls?.[id], () => undefined)
    urls.set(id, { expires: Date.now() + 60_000, promise })
    void promise.then(url => { if (!url && urls.get(id)?.promise === promise) urls.delete(id) })
    return promise
  }
}

function PreviewPhoto({ pinId, sign }: { pinId: string; sign: SignPhoto }) {
  const images = usePinImagesBackend()
  const [ids, setIds] = useState<string[]>([])
  const [index, setIndex] = useState(0)
  const [photo, setPhoto] = useState<{ id: string; url: string } | null>(null)
  const id = ids[index]
  useEffect(() => {
    let current = true
    images?.listPinImages(pinId).then(result => {
      if (current && !result.error && result.slots)
        setIds(result.slots.filter(slot => slot.state === 'active').map(slot => slot.imageId))
    }, () => {})
    return () => { current = false }
  }, [images, pinId])
  useEffect(() => {
    if (!id) return
    let current = true
    sign(id).then(url => {
      if (!current) return
      if (url) setPhoto({ id, url })
      else setIndex(i => i + 1)
    })
    return () => { current = false }
  }, [id, sign])
  return photo && photo.id === id ? <img className="map-preview__photo" src={photo.url} alt=""
    onError={() => setIndex(index + 1)} /> : null
}

function SpeciesSummary({ species, cluster }: { species: Species[]; cluster: boolean }) {
  const language = useFishLanguage()
  const all = [...new Map(species.map(fish => [fish.id, fish])).values()]
  if (cluster) all.sort((a, b) => registerName(a,language).localeCompare(registerName(b,language),language) || a.id - b.id)
  if (!all.length) return null
  return <div className="map-preview__fish">
    <span className="map-preview__label">{cluster ? 'Fish in this area' : 'Fish species'}</span>
    <ul className="map-preview__names">
      {all.slice(0, 3).map(fish => <li key={fish.id}>{registerName(fish,language)}</li>)}
      {all.length > 3 && <li className="map-preview__more">+{all.length - 3} more</li>}
    </ul>
  </div>
}

function Card({ map, hit, cluster, children }: {
  map: MapLibreMap; hit: PinHit; cluster: boolean; children: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const container = map.getContainer()
    const layout = () => positionHoverCard(el, container, hit, cluster)
    layout()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null
    observer?.observe(el)
    observer?.observe(container)
    map.on('resize', layout)
    return () => { observer?.disconnect(); map.off('resize', layout) }
  }, [map, hit, cluster])
  return <aside ref={ref} className="map-preview" role="tooltip" aria-label={cluster ? 'Fishing area preview' : 'Fishing spot preview'}>
    {children}
  </aside>
}

function ReadPreview({ map, frame, hit, zone, backend, filter, sign }: Props & {
  hit: PinHit; zone: MapZone; sign: SignPhoto
}) {
  const [page, setPage] = useState<ZonePage | null>(null)
  const [ownSpecies, setOwnSpecies] = useState<Species[]>([])
  const species = useSpeciesBackend()
  useEffect(() => {
    const request = new AbortController()
    backend.detail(frame.cells, filter, zone.zone, null, request.signal).then(async result => {
      const leader = result.leader
      if (request.signal.aborted || !leader || !result.total || leader.id !== hit.id ||
          (result.total > 1) !== (zone.total > 1) || (!leader.isOwn && leader.visibility !== 'public')) return
      setPage(result)
      if (result.total === 1 && leader.isOwn && leader.visibility === 'private' && species) {
        const response = await species.listPinSpecies(leader.id)
        if (!request.signal.aborted && !response.error && response.species) setOwnSpecies(response.species)
      }
    }).catch(() => {})
    return () => request.abort()
  }, [backend, frame, filter, hit.id, zone, species])

  if (!page?.leader) return null
  const leader = page.leader
  const cluster = page.total > 1
  const creator = page.original?.creator ?? leader.creator
  const count = page.original?.favourites ?? (leader.pinType === 'normal' && leader.visibility === 'public' ? leader.popularity : null)
  return <Card map={map} hit={hit} cluster={cluster}>
    {cluster ? <>
      <h2 className="map-preview__title map-preview__area-title">Fishing area <span>· {page.total.toLocaleString()} spots</span></h2>
      <span className="map-preview__label">Top fishing spots</span>
      <ol className="map-preview__ranking">
        {(page.topSpots ?? [leader]).slice(0, 3).map(spot => <li key={spot.id}><span>{spot.name}</span></li>)}
      </ol>
    </> : <>
      <div className="map-preview__head">
        <div className="map-preview__identity">
          <h2 className="map-preview__title">{leader.name}</h2>
          {creator && <p className="map-preview__creator">By {creator}</p>}
        </div>
        <PreviewPhoto pinId={leader.id} sign={sign} />
      </div>
      <p className="map-preview__meta">
        <span>{leader.pinType === 'favorite' ? 'Private favourite copy' : leader.visibility === 'private' ? 'Private' : 'Public'}</span>
        {count != null && <span><span aria-hidden="true">♡ </span>{count.toLocaleString()} {count === 1 ? 'favourite' : 'favourites'}</span>}
      </p>
    </>}
    <SpeciesSummary species={!cluster && leader.visibility === 'private' ? ownSpecies : page.species} cluster={cluster} />
  </Card>
}

export default function MapHoverPreview(props: Props) {
  const images = usePinImagesBackend()
  const sign = useMemo(() => photoSigner(images), [images])
  const { hit, zone } = props
  return hit && zone ? <ReadPreview key={hit.id} {...props} hit={hit} zone={zone} sign={sign} /> : null
}
