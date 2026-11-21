export const DELETE_CONFIRM_TEXT =
  "Delete this fishing spot permanently? The spot and its photos are removed for good, including from other users' favourites. Other users' saved copies keep their text, position and fish species."

export interface ConfirmDeleteProps {
  busy: boolean
  error: string | null
  onConfirm: () => void
  onCancel: () => void
}

/** Explicit confirmation before `delete_own_pin` (D-41, Requirement 31.20). */
export default function ConfirmDelete({ busy, error, onConfirm, onCancel }: ConfirmDeleteProps) {
  return (
    <div className="pin-popup__overlay" role="alertdialog" aria-labelledby="pin-popup-confirm-title" aria-describedby="pin-popup-confirm-text">
      <div className="pin-popup__confirm">
        <h3 id="pin-popup-confirm-title" className="pin-popup__confirm-title">
          Delete fishing spot
        </h3>
        <p id="pin-popup-confirm-text">{DELETE_CONFIRM_TEXT}</p>
        {error && (
          <p className="pin-popup__error" role="alert">
            {error}
          </p>
        )}
        <div className="pin-popup__actions">
          <button type="button" className="pin-popup__button" disabled={busy} onClick={onCancel} autoFocus>
            Cancel
          </button>
          <button type="button" className="pin-popup__button pin-popup__button--danger" disabled={busy} onClick={onConfirm}>
            Delete permanently
          </button>
        </div>
      </div>
    </div>
  )
}
