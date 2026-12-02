import type { ReactNode } from 'react'
import FishCard from '../../species/FishCard'
import type { PermitRequired, Species } from '../../supabase/backend'
import '../layer/mapHover.css'
import './pinHover.css'
import { HOVER_SPECIES, shortDescription } from './shortDescription'

const PERMIT_TEXT: Record<PermitRequired, string> = { yes: 'Yes', no: 'No', unknown: "Don't know" }

export interface PinHoverPreviewProps {
  name: string
  creator?: string | null
  /** Visibility, favourites and similar one-line facts. */
  meta?: ReactNode
  permit?: PermitRequired
  photo?: ReactNode
  /** Species in saved sort order. */
  species: Species[]
  /** Only ever the public description the viewer may read. */
  description?: string | null
}

/** Presentation only: the card body shared by the map hover and the cluster panel list. Not interactive. */
export default function PinHoverPreview({ name, creator, meta, permit, photo, species, description }: PinHoverPreviewProps) {
  const shown = species.slice(0, HOVER_SPECIES)
  return <div className="pin-hover">
    <div className="map-preview__head">
      <div className="map-preview__identity">
        <h2 className="map-preview__title">{name}</h2>
        {creator && <p className="map-preview__creator">By {creator}</p>}
      </div>
      {photo}
    </div>
    {meta && <p className="map-preview__meta">{meta}</p>}
    {permit && <p className="pin-hover__permit">Fishing permit: {PERMIT_TEXT[permit]}</p>}
    {shown.length > 0 && <div className="pin-hover__fish">
      <span className="map-preview__label">Fish species</span>
      <ul className="pin-hover__species" aria-label="Fish species">
        {shown.map(fish => <li key={fish.id}><FishCard species={fish} size="compact" layout="stacked" illustrated /></li>)}
      </ul>
      {species.length > HOVER_SPECIES && <span className="map-preview__more">+{species.length - HOVER_SPECIES} more</span>}
    </div>}
    {description && <p className="pin-hover__description">{shortDescription(description)}</p>}
  </div>
}
