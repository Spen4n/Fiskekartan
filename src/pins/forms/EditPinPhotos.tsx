import type { EditPhotoSlot } from '../../supabase/backend'
import { samePhotoSlot, type EditPhotoGallery } from './useEditPhotoSlots'

export function EditPinPhotos({ gallery, removed, onRemove, onUndo, canUndo }: {
  gallery: EditPhotoGallery
  removed: EditPhotoSlot[]
  onRemove: (slot: EditPhotoSlot) => void
  onUndo: (slot: EditPhotoSlot) => void
  canUndo: boolean
}) {
  return (
    <section aria-label="Saved photos" className="pin-photos">
      <strong>Saved photos</strong>
      {gallery.slots === null && !gallery.error && <p role="status">Loading photos…</p>}
      {gallery.error && <p role="alert">{gallery.error} <button type="button" className="pin-popup__button" onClick={gallery.retry}>Reload photos</button></p>}
      {gallery.slots && (
        <>
          <p>{gallery.slots.length} of 7 slots occupied.</p>
          <ul className="pin-photos__status">
            {gallery.slots.map(slot => {
              const number = slot.sortOrder + 1
              const marked = removed.some(s => samePhotoSlot(s, slot))
              const url = slot.imageId ? gallery.urls[slot.imageId] : null
              return (
                <li key={slot.sortOrder}>
                  {url && <img src={url} alt={`Saved photo ${number}`} width="64" height="64" />}
                  <span>{slot.state === 'unavailable' ? `Slot ${number} · Unavailable inherited photo`
                    : slot.state === 'reserved' ? `Slot ${number} · Unfinished upload`
                    : `Photo ${number}${url ? '' : ' · Preview unavailable'}`}</span>{' '}
                  {marked ? <>
                    <span>Will be removed on save. </span>
                    <button type="button" className="pin-popup__button" disabled={!canUndo} onClick={() => onUndo(slot)}>Undo</button>
                  </> : <button type="button" className="pin-popup__button" onClick={() => onRemove(slot)} aria-label={`Remove saved photo ${number}`}>Remove</button>}
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
