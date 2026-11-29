import { tr } from '../../moderation/labels'

export interface GalleryViewerProps {
  onReport?: (index:number)=>void
  urls: string[]
  /** Index of the enlarged image, or null while the grid of all images is shown. */
  index: number | null
  /** Enlarge image `index`. */
  onSelect: (index: number) => void
  /** From the enlarged image back to the grid. */
  onBackToGrid: () => void
  onClose: () => void
}

/**
 * Gallery window. Grid mode shows ALL images (at most seven) at once; selecting one shows it
 * enlarged with previous/next and a way back to the grid. Escape is handled by the container.
 */
export default function GalleryViewer({ urls, index, onSelect, onBackToGrid, onClose, onReport }: GalleryViewerProps) {
  const last = urls.length - 1
  if (index === null) {
    return (
      <div className="pin-popup__overlay pin-popup__viewer" role="dialog" aria-label="Photos">
        <ul className="pin-popup__grid" aria-label="All photos">
          {urls.map((url, i) => (
            <li key={url}>
              <button type="button" aria-label={`Enlarge photo ${i + 1}`} onClick={() => onSelect(i)}>
                <img src={url} alt={`Fishing spot photo ${i + 1} of ${urls.length}`} />
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="pin-popup__button" onClick={onClose} autoFocus>
          Close photos
        </button>
      </div>
    )
  }
  const at = Math.min(Math.max(index, 0), last)
  return (
    <div className="pin-popup__overlay pin-popup__viewer" role="dialog" aria-label="Photos">
      <img src={urls[at]} alt={`Fishing spot photo ${at + 1} of ${urls.length}`} />
      <div className="pin-popup__actions">
        <button type="button" className="pin-popup__button" disabled={at <= 0} onClick={() => onSelect(at - 1)}>
          Previous
        </button>
        <span className="pin-popup__counter" aria-live="polite">
          {at + 1} / {urls.length}
        </span>
        <button type="button" className="pin-popup__button" disabled={at >= last} onClick={() => onSelect(at + 1)}>
          Next
        </button>
      </div>
      <div className="pin-popup__actions">
        {onReport && <button type="button" className="pin-popup__button" onClick={()=>onReport(at)}>{tr('Report photo','Rapportera bild')}</button>}
        <button type="button" className="pin-popup__button" onClick={onBackToGrid} autoFocus>
          All photos
        </button>
        <button type="button" className="pin-popup__button" onClick={onClose}>
          Close photos
        </button>
      </div>
    </div>
  )
}
