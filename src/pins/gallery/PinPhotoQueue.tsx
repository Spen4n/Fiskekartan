import { PHOTO_LIMIT_MESSAGE, type PhotoQueue, type PhotoStatus } from './usePinPhotos'

const STATUS_TEXT: Record<Exclude<PhotoStatus, 'failed' | 'ready'>, string> = {
  waiting: 'Waiting',
  uploading: 'Uploading…',
  processing: 'Processing…',
  done: 'Done',
}

export function PhotoPicker({ queue, disabled = false }: { queue: PhotoQueue; disabled?: boolean }) {
  const { photosFull, onPickPhotos, preparing, photoProblems, photos, removePhoto } = queue
  return (
    <div className="pin-photos">
      <label>
        Photos (optional)
        <input
          type="file"
          multiple
          accept="image/*"
          disabled={disabled || photosFull}
          onChange={onPickPhotos}
          data-testid="pin-photo-input"
        />
      </label>
      {photosFull && <p className="pin-form__hint">{PHOTO_LIMIT_MESSAGE}</p>}
      {preparing > 0 && <p role="status">Preparing photos…</p>}
      {photoProblems.length > 0 && (
        <ul className="pin-photos__problems" aria-label="Photo problems">
          {photoProblems.map((text, index) => (
            <li key={index} className="pin-panel__error">
              {text}
            </li>
          ))}
        </ul>
      )}
      {photos.length > 0 && (
        <ul className="pin-photos__list" aria-label="Selected photos">
          {photos.map((photo, index) => (
            <li key={photo.key} className="pin-photos__item">
              <img src={photo.previewUrl} alt={`Photo ${index + 1} preview`} />
              <span className="pin-photos__number" aria-hidden="true">
                {index + 1}
              </span>
              <button
                type="button"
                className="pin-photos__remove"
                aria-label={`Remove photo ${index + 1}`}
                disabled={disabled}
                onClick={() => removePhoto(photo.key)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function PhotoProgress({ photos }: { photos: PhotoQueue['photos'] }) {
  return (
    <ul className="pin-photos__status" aria-label="Photo upload progress">
      {photos.map((photo, index) => (
        <li key={photo.key}>
          Photo {index + 1}:{' '}
          {photo.status === 'failed'
            ? `Failed. ${photo.message ?? ''}`.trim()
            : photo.status === 'ready'
              ? 'Waiting'
              : STATUS_TEXT[photo.status]}
        </li>
      ))}
    </ul>
  )
}
