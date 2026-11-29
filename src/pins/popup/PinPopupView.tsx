/**
 * Layout of the pin popup (D-48). Plain props only: no backend imports, no permission logic.
 * Everything owner-only is rendered solely because the container passes the matching flag/handler.
 * pinPopup.css owns the layout and draws its visual defaults from the shared UI theme.
 *
 * Arrangement: left column "3D pin preview"; right area with the header (name, creator, permit,
 * favourite count, pencil, X), the Description and Private notes boxes side by side, the image
 * gallery strip, a divider, the fish row and (owner) the bin at the bottom right.
 */
import type { ReactNode } from 'react'
import type { PinDesign } from '../../pin-design/types'
import type { Species } from '../../supabase/backend'
import ConfirmDelete from './ConfirmDelete'
import FishRow from './FishRow'
import { tr } from '../../moderation/labels'
import GalleryViewer from './GalleryViewer'
import PinSlot3D from './PinSlot3D'
import PinSpeciesView from './PinSpeciesView'
import './pinPopup.css'

const PERMIT_LABEL = { yes: 'Yes', no: 'No', unknown: "Don't know" } as const
/** Thumbnails in the strip; the gallery window shows all of them. */
export const GALLERY_STRIP_COUNT = 3

export interface PinPopupViewProps {
  status: 'loading' | 'ready' | 'missing' | 'error'
  /** Shown for `missing` and `error`. */
  message: string | null
  name: string
  description: string | null
  permitRequired: 'yes' | 'no' | 'unknown'
  permitInfo: string | null
  visibility: 'private' | 'public'
  pinType: 'normal' | 'favorite'
  /** Plain text unless `onOpenCreatorProfile` is given. */
  creatorName: string | null
  /** The creator name becomes a link ONLY when given (owner id known and a profile view exists). */
  onOpenCreatorProfile?: () => void
  /** "View on Map" button, rendered only when given (spot coordinates known and the map available). */
  onViewOnMap?: () => void
  design: PinDesign
  /** Rendered at the top right only when not null (and the pin is public). */
  favouriteCount: number | null
  onReport?: (image:string|null)=>void
  favouriteAction?: ReactNode
  images: Array<{ imageId: string; url: string }>
  species: Species[]
  /** Private notes box: rendered only when `canSeeNotes`. Never mixed with the description. */
  canSeeNotes: boolean
  note: string | null
  /** Bin, bottom right: rendered only when `canDelete` and `onDelete` is given. */
  canDelete: boolean
  onDelete?: () => void
  /** Pencil, top right: rendered ONLY when a handler is provided. */
  onEdit?: () => void
  /** Edit dialog from the container, or null. Rendered above the panel. */
  editDialog: ReactNode | null
  onClose: () => void
  onOpenSpecies: (speciesId: number) => void
  /** `null` opens the grid of all images, a number opens that image enlarged. */
  onOpenGallery: (index: number | null) => void
  /** Species page (SpeciesDetail with its Back button) from the container; non-null switches the panel. */
  speciesView: ReactNode | null
  galleryOpen: boolean
  /** Enlarged image, or null for the grid. */
  galleryIndex: number | null
  onGalleryIndexChange: (index: number) => void
  onGalleryBack: () => void
  onCloseGallery: () => void
  /** Non-null while the delete confirmation is open. */
  confirmDelete: { busy: boolean; error: string | null; onConfirm: () => void; onCancel: () => void } | null
}

function PencilIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  )
}
function BinIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  )
}

export default function PinPopupView(props: PinPopupViewProps) {
  const { status, speciesView } = props
  const permit = PERMIT_LABEL[props.permitRequired]
  const showDelete = props.canDelete && Boolean(props.onDelete)
  const showPin = status === 'ready' && speciesView === null

  return (
    <div className="pin-popup__backdrop">
      <div className="pin-popup" role="dialog" aria-labelledby="pin-popup-title" tabIndex={-1} data-pin-popup="">
        <section className="pin-popup__pin-column" aria-label="3D pin preview">
          <h3 className="pin-popup__section-title">3D pin preview</h3>
          <div className="pin-popup__pin">
            <PinSlot3D design={props.design} />
          </div>
        </section>

        <div className="pin-popup__main">
          <header className="pin-popup__header">
            <div className="pin-popup__heading">
              <h2 id="pin-popup-title" className="pin-popup__title">
                {props.name || 'Fishing spot'}
              </h2>
              {status === 'ready' && (props.visibility === 'public' || props.pinType === 'favorite') && (
                <p className="pin-popup__badges">
                  {props.visibility === 'public' && <span className="pin-popup__badge">Public</span>}
                  {props.pinType === 'favorite' && <span className="pin-popup__badge">Saved copy</span>}
                </p>
              )}
              {status === 'ready' && (
                <>
                  {props.creatorName && (
                    <p className="pin-popup__creator">
                      Created by{' '}
                      {props.onOpenCreatorProfile ? (
                        <button type="button" className="pin-popup__link" onClick={props.onOpenCreatorProfile}>
                          {props.creatorName}
                        </button>
                      ) : (
                        <strong>{props.creatorName}</strong>
                      )}
                    </p>
                  )}
                  <p className="pin-popup__permit">
                    Fishing permit: {permit}
                  </p>
                  {props.onViewOnMap && (
                    <button type="button" className="pin-popup__link" onClick={props.onViewOnMap}>
                      View on Map
                    </button>
                  )}
                </>
              )}
            </div>
            <div className="pin-popup__header-actions">
              {props.visibility === 'public' && props.favouriteCount !== null && (
                <span className="pin-popup__favourites" aria-label={`${props.favouriteCount} favourites`}>
                  <span aria-hidden="true">♥</span> {props.favouriteCount}
                </span>
              )}
              {props.onEdit && (
                <button type="button" className="pin-popup__icon-button" aria-label="Edit fishing spot" onClick={props.onEdit}>
                  <PencilIcon />
                </button>
              )}
              <button type="button" className="pin-popup__icon-button" aria-label="Close" onClick={props.onClose}>
                <span aria-hidden="true">×</span>
              </button>
            </div>
          </header>

          {status === 'loading' && (
            <p className="pin-popup__note" role="status">
              Loading…
            </p>
          )}
          {(status === 'error' || status === 'missing') && (
            <p className="pin-popup__error" role="alert">
              {props.message}
            </p>
          )}
          {status === 'ready' && speciesView !== null && <PinSpeciesView>{speciesView}</PinSpeciesView>}

          {showPin && (
            <>
              {props.permitInfo?.trim() && (
                <section className="pin-popup__box" aria-label="Fishing permit information">
                  <h3 className="pin-popup__section-title">Fishing permit information</h3>
                  <p>{props.permitInfo}</p>
                </section>
              )}
              <div className="pin-popup__boxes">
                <section className="pin-popup__box pin-popup__box--description" aria-label="Description">
                  <h3 className="pin-popup__section-title">Description</h3>
                  {props.description ? (
                    <p className="pin-popup__description">{props.description}</p>
                  ) : (
                    <p className="pin-popup__empty">No description.</p>
                  )}
                </section>
                {props.canSeeNotes && (
                  <section className="pin-popup__box pin-popup__box--notes" aria-label="Private notes">
                    <h3 className="pin-popup__section-title">Private notes (owner only)</h3>
                    {props.note ? <p className="pin-popup__description">{props.note}</p> : <p className="pin-popup__empty">No private notes.</p>}
                  </section>
                )}
              </div>

              {props.images.length > 0 && (
                <section className="pin-popup__gallery" aria-label="Image gallery">
                  <h3 className="pin-popup__section-title">Image gallery</h3>
                  <div className="pin-popup__gallery-row">
                    <ul className="pin-popup__thumbs">
                      {props.images.slice(0, GALLERY_STRIP_COUNT).map((image, index) => (
                        <li key={image.imageId}>
                          <button type="button" aria-label={`Open photo ${index + 1}`} onClick={() => props.onOpenGallery(index)}>
                            <img src={image.url} alt="" loading="lazy" />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <button type="button" className="pin-popup__link" onClick={() => props.onOpenGallery(null)}>
                      View gallery
                    </button>
                  </div>
                </section>
              )}

              <hr className="pin-popup__divider" />

              <section className="pin-popup__fish-section" aria-label="Fish species">
                <h3 className="pin-popup__section-title">Fish species</h3>
                {props.species.length > 0 ? (
                  <FishRow species={props.species} onOpenSpecies={props.onOpenSpecies} />
                ) : (
                  <p className="pin-popup__empty">No fish species added.</p>
                )}
              </section>
            </>
          )}

          {showPin && props.favouriteAction}
          {showPin && props.onReport && <button className="pin-popup__button" onClick={()=>props.onReport?.(null)}>{tr('Report','Rapportera')}</button>}

          {showDelete && (
            <div className="pin-popup__footer">
              <button type="button" className="pin-popup__icon-button pin-popup__delete" aria-label="Delete fishing spot" onClick={props.onDelete}>
                <BinIcon />
              </button>
            </div>
          )}
        </div>
      </div>

      {props.galleryOpen && props.images.length > 0 && (
        <GalleryViewer
          urls={props.images.map((i) => i.url)}
          index={props.galleryIndex}
          onSelect={props.onGalleryIndexChange}
          onBackToGrid={props.onGalleryBack}
          onClose={props.onCloseGallery}
          onReport={props.onReport ? index=>props.onReport?.(props.images[index].imageId) : undefined}
        />
      )}
      {props.confirmDelete && <ConfirmDelete {...props.confirmDelete} />}
      {props.editDialog}
    </div>
  )
}
