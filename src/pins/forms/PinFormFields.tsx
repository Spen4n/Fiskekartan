/**
 * Field components shared by CreatePinForm and EditPinForm, so the two forms show the same labels,
 * limits and help texts. Markup and class names are those of the original create form.
 */
import type { PermitRequired, PinVisibility } from '../api'

/** Match the database CHECKs: pins.description <= 2000, pin_private_notes.note <= 5000. */
export const MAX_DESCRIPTION = 2000
export const MAX_NOTE = 5000
export const DESCRIPTION_HELP = 'Shown to others if the spot is public.'
export const NOTE_HELP = 'Only you can see these, even if the spot is public.'

const PERMIT_OPTIONS: ReadonlyArray<{ value: PermitRequired; label: string }> = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unknown', label: "Don't know" },
]

export function PermitFieldset({
  value,
  onChange,
  name = 'permit_required',
}: {
  value: PermitRequired | null
  onChange: (value: PermitRequired) => void
  name?: string
}) {
  return (
    <fieldset className="pin-form__permit">
      <legend>Fishing permit required?</legend>
      {PERMIT_OPTIONS.map((option) => (
        <label key={option.value} className="pin-form__radio">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  )
}

export function VisibilityFieldset({
  value,
  onChange,
  name = 'visibility',
}: {
  value: PinVisibility
  onChange: (value: PinVisibility) => void
  name?: string
}) {
  return (
    <fieldset className="pin-form__permit">
      <legend>Visibility</legend>
      <label className="pin-form__radio">
        <input type="radio" name={name} value="private" checked={value === 'private'} onChange={() => onChange('private')} />
        Private (default)
      </label>
      <label className="pin-form__radio">
        <input type="radio" name={name} value="public" checked={value === 'public'} onChange={() => onChange('public')}
          aria-describedby={value === 'public' ? `${name}-coordinates` : undefined} />
        Public
      </label>
      {value === 'public' && <p id={`${name}-coordinates`} className="pin-form__notice">
        Anyone, including guests, can see this spot’s exact coordinates while it is public.
      </p>}
    </fieldset>
  )
}

/** Description or private note: textarea with help text and a character counter. */
export function LongTextField({
  kind,
  label,
  value,
  onChange,
}: {
  kind: 'description' | 'note'
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const max = kind === 'description' ? MAX_DESCRIPTION : MAX_NOTE
  const help = kind === 'description' ? DESCRIPTION_HELP : NOTE_HELP
  const prefix = `pin-${kind}`
  return (
    <>
      <label>
        {label}
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          maxLength={max}
          aria-describedby={`${prefix}-help ${prefix}-count`}
        />
      </label>
      <p id={`${prefix}-help`} className="pin-form__hint">
        {help}
      </p>
      <p id={`${prefix}-count`} className="pin-form__hint pin-form__counter" data-testid={`${kind}-count`}>
        {value.length} / {max}
      </p>
    </>
  )
}
