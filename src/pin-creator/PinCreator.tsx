import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { useIsLandscapePhone } from '../hooks/useIsLandscapePhone'
import { useIsMobile } from '../hooks/useIsMobile'
import { PALETTE_V1 } from '../pin-design/palettes/v1'
import {
  GAP_VALUES, MAX_ROTATION, ROTATION_STEP, SHAPE_KINDS, SHAPE_SIZES,
  type Gap, type PinDesign, type ShapeKind, type ShapeSize,
} from '../pin-design/types'
import { validatePinDesign } from '../pin-design/validatePinDesign'
import {
  addLayer, canAddLayer, canRemoveLayer, defaultDraft, designsEqual, removeLayer, stepRotation, updateLayer,
} from './designEditing'
import { useOwnDesign } from './OwnDesignContext'
import PinPreviewCanvas from './PinPreviewCanvas'
import { INVALID_DESIGN_MESSAGE } from './saveErrors'
import './PinCreator.css'

export interface PinCreatorProps {
  onClose: () => void
}

const SIZE_NAMES: Record<ShapeSize, string> = { S: 'Small', M: 'Medium', L: 'Large' }
const GAP_NAMES: Record<Gap, string> = { 0: 'None', 1: 'Small', 2: 'Large' }
const GAP_SUMMARY: Record<Gap, string> = { 0: 'No gap', 1: 'Small gap', 2: 'Large gap' }
const SAVED_MESSAGE = 'Pin design saved.'
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'

// Fullscreen API with the older webkit names as a defensive fallback (older iPad/Safari).
type FsDocument = Document & {
  webkitFullscreenEnabled?: boolean
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}
type FsElement = HTMLElement & { webkitRequestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void }

function fullscreenElement(): Element | null {
  const doc = document as FsDocument
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null
}

/** True when the browser allows fullscreen and elements can request it. Otherwise no button is shown. */
function fullscreenSupported(): boolean {
  const doc = document as FsDocument
  if (!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled)) return false
  const el = document.documentElement as FsElement
  return typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function'
}

const FULLSCREEN_UNAVAILABLE = 'Fullscreen is not available.'

function FullscreenIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {active ? (
        <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
      ) : (
        <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
      )}
    </svg>
  )
}

type GroupId = 'shape' | 'colour' | 'size' | 'rotx' | 'roty' | 'gap'

const label = (kind: ShapeKind): string => kind.charAt(0).toUpperCase() + kind.slice(1)

function layerTag(index: number, count: number): string {
  if (count === 1) return ''
  if (index === 0) return ' (bottom)'
  if (index === count - 1) return ' (top)'
  return ''
}

/** Full dialog for editing the user's own pin design. Closing never writes anything. */
export default function PinCreator({ onClose }: PinCreatorProps) {
  const { design: saved, status } = useOwnDesign()
  if (status === 'loading') return <LoadingDialog onClose={onClose} />
  return <Editor saved={saved} loadFailed={status === 'error'} onClose={onClose} />
}

/** Shown while the saved design is read. Escape and Close work here too. */
function LoadingDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    ref.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      opener?.focus()
    }
  }, [onClose])
  return (
    <div className="pin-creator__backdrop">
      <div className="pin-creator pin-creator--small" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={ref}>
        <h2 id={titleId} className="pin-creator__title">
          Pin Creator
        </h2>
        <p role="status">Loading your pin design…</p>
        <button type="button" className="pin-creator__button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}

interface EditorProps {
  saved: PinDesign
  loadFailed: boolean
  onClose: () => void
}

function Editor({ saved, loadFailed, onClose }: EditorProps) {
  const { save } = useOwnDesign()
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<PinDesign>(() => structuredClone(saved))
  const [selected, setSelected] = useState(0)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [confirming, setConfirming] = useState(false)
  // Accordion state is UI only. It is not part of the draft, so it never affects the dirty state.
  const [openGroup, setOpenGroup] = useState<GroupId | null>('shape')
  const toggleGroup = useCallback((id: GroupId) => setOpenGroup((cur) => (cur === id ? null : id)), [])
  // Landscape phones use one compact toolbar that can be collapsed. Also UI only; portrait ignores it.
  const landscape = useIsLandscapePhone()
  const [toolbarCollapsed, setToolbarCollapsed] = useState(false)
  const collapsed = landscape && toolbarCollapsed
  const actionsId = `${titleId}-actions`

  // Optional fullscreen, phones only. The target is the dialog element itself: it then fills the screen,
  // stays on top (top layer) and the backdrop is not needed. State only follows fullscreenchange.
  const mobile = useIsMobile()
  const showFullscreen = (mobile || landscape) && fullscreenSupported()
  const [isFullscreen, setIsFullscreen] = useState(false)
  const enteredFullscreen = useRef(false)
  useEffect(() => {
    const sync = () => {
      const active = fullscreenElement() !== null && fullscreenElement() === dialogRef.current
      if (!active) enteredFullscreen.current = false
      setIsFullscreen(active)
    }
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
    }
  }, [])
  /** Leaves fullscreen if the Pin Creator entered it. Safe to call when not active. */
  const leaveFullscreen = useCallback(() => {
    if (!enteredFullscreen.current) return
    enteredFullscreen.current = false
    const doc = document as FsDocument
    if (fullscreenElement() === null) return
    try {
      const result = doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen?.()
      Promise.resolve(result).catch(() => {})
    } catch {
      // Already out of fullscreen.
    }
  }, [])
  useEffect(() => leaveFullscreen, [leaveFullscreen]) // on unmount
  function toggleFullscreen() {
    if (isFullscreen) {
      enteredFullscreen.current = true
      leaveFullscreen()
      return
    }
    const el = dialogRef.current as FsElement | null
    if (!el) return
    try {
      const result = el.requestFullscreen
        ? el.requestFullscreen({ navigationUI: 'hide' })
        : el.webkitRequestFullscreen?.({ navigationUI: 'hide' })
      enteredFullscreen.current = true
      Promise.resolve(result).catch(() => {
        enteredFullscreen.current = false
        setMessage({ kind: 'error', text: FULLSCREEN_UNAVAILABLE })
      })
    } catch {
      enteredFullscreen.current = false
      setMessage({ kind: 'error', text: FULLSCREEN_UNAVAILABLE })
    }
  }
  const fullscreenButton = showFullscreen && (
    <button
      type="button"
      className="pin-creator__button pin-creator__fullscreen"
      aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
      onClick={toggleFullscreen}
    >
      <FullscreenIcon active={isFullscreen} />
    </button>
  )

  const dirty = !designsEqual(draft, saved)
  const valid = validatePinDesign(draft).ok
  const count = draft.shapes.length
  const layer = draft.shapes[Math.min(selected, count - 1)]
  const sel = Math.min(selected, count - 1)

  // Selecting from the 3D preview only changes the selection, never the draft or the dirty state.
  const onSelectFromPreview = useCallback((index: number) => setSelected(index), [])

  const edit = useCallback((next: PinDesign) => {
    setDraft(next)
    setMessage(null)
  }, [])

  // Focus the dialog on open and give focus back to the opener on close.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.focus()
    return () => opener?.focus()
  }, [])

  const closeEditor = useCallback(() => {
    leaveFullscreen()
    onClose()
  }, [leaveFullscreen, onClose])

  const requestClose = useCallback(() => {
    if (saving) return
    if (dirty) setConfirming(true)
    else closeEditor()
  }, [saving, dirty, closeEditor])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      // While fullscreen, Escape belongs to the browser: it leaves fullscreen first. The close/discard
      // flow only runs on a later Escape. (Most browsers do not even deliver this keydown.)
      if (fullscreenElement() !== null) return
      if (confirming) setConfirming(false)
      else requestClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [confirming, requestClose])

  // Keep Tab inside the dialog.
  function onDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab' || !dialogRef.current) return
    const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => el.offsetParent !== null || el === document.activeElement,
    )
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (event.shiftKey && (active === first || active === dialogRef.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  async function onSave() {
    if (saving || !dirty) return
    if (!validatePinDesign(draft).ok) {
      setMessage({ kind: 'error', text: INVALID_DESIGN_MESSAGE })
      return
    }
    setSaving(true)
    setMessage(null)
    const failure = await save(draft)
    setSaving(false)
    setMessage(failure ? { kind: 'error', text: failure } : { kind: 'ok', text: SAVED_MESSAGE })
  }

  function onAdd() {
    if (!canAddLayer(draft)) return
    edit(addLayer(draft))
    setSelected(count)
  }

  function onRemove(index: number) {
    if (!canRemoveLayer(draft)) return
    edit(removeLayer(draft, index))
    setSelected(index < sel ? sel - 1 : index === sel ? Math.max(0, index - 1) : sel)
  }

  function onReset() {
    edit(defaultDraft())
    setSelected(0)
  }

  const order = draft.shapes.map((_, i) => count - 1 - i) // top layer first

  const saveLabel = saving ? 'Saving…' : 'Save pin design'
  const saveDisabled = !dirty || !valid || saving
  const messageEl = (
    <p
      className="pin-creator__message"
      data-kind={message?.kind ?? 'none'}
      role={message?.kind === 'error' ? 'alert' : 'status'}
    >
      {message?.text}
    </p>
  )
  const loadFailedEl = loadFailed && (
    <p className="pin-creator__message" data-kind="error">
      Your saved design could not be loaded. Saving will replace it.
    </p>
  )

  return (
    <div className="pin-creator__backdrop">
      <div
        className="pin-creator"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        ref={dialogRef}
        onKeyDown={onDialogKeyDown}
      >
        {landscape ? (
          <header className="pin-creator__header pin-creator__toolbar" data-collapsed={collapsed}>
            <h2 id={titleId} className="pin-creator__title" hidden={collapsed}>
              Pin Creator
            </h2>
            <span className="pin-creator__dirty pin-creator__dirty--compact" role="status">
              {dirty && (
                <>
                  <span className="pin-creator__dot" aria-hidden="true" />
                  <span aria-hidden="true">Unsaved</span>
                  <span className="pin-creator__sr-only">Unsaved changes</span>
                </>
              )}
            </span>
            {messageEl}
            <div id={actionsId} className="pin-creator__toolbar-actions" hidden={collapsed}>
              {fullscreenButton}
              <button
                type="button"
                className="pin-creator__button pin-creator__button--primary"
                aria-label={saveLabel}
                disabled={saveDisabled}
                onClick={onSave}
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button type="button" className="pin-creator__button" onClick={requestClose}>
                Close
              </button>
            </div>
            <button
              type="button"
              className="pin-creator__button pin-creator__toolbar-toggle"
              aria-expanded={!collapsed}
              aria-controls={`${titleId} ${actionsId}`}
              aria-label={collapsed ? 'Show toolbar' : 'Hide toolbar'}
              onClick={() => setToolbarCollapsed((c) => !c)}
            >
              <span aria-hidden="true">{collapsed ? '▾ Show' : '▴'}</span>
            </button>
          </header>
        ) : (
          <header className="pin-creator__header">
            <h2 id={titleId} className="pin-creator__title">
              Pin Creator
            </h2>
            <span className="pin-creator__dirty" role="status">
              {dirty ? 'Unsaved changes' : ''}
            </span>
            {fullscreenButton}
            <button type="button" className="pin-creator__button" onClick={requestClose}>
              Close
            </button>
          </header>
        )}

        <div className="pin-creator__body">
          {/* Fixed area: it is never inside the scroll container below. */}
          <section className="pin-creator__preview-pane" aria-label="Preview">
            <div className="pin-creator__preview">
              <PinPreviewCanvas design={draft} selected={sel} onSelectLayer={onSelectFromPreview} />
            </div>
          </section>

          {/* The one scroll area on phones. On desktop it is display: contents and the layout is unchanged. */}
          <div className="pin-creator__scroll">
          {landscape && loadFailedEl}
          <section className="pin-creator__column pin-creator__column--layers" aria-label="Layers">
            <h3 className="pin-creator__heading">Layers, top to bottom</h3>
            {/* The move up/down reorder UI was removed by owner decision and may return later (e.g. drag-and-drop). 
               moveLayer() in designEditing.ts is kept and tested. */}
            <ol className="pin-creator__layers" aria-label="Layers, top to bottom">
              {order.map((i) => {
                const s = draft.shapes[i]
                return (
                  <li key={i} className="pin-creator__layer" data-selected={i === sel}>
                    <button
                      type="button"
                      className="pin-creator__layer-select"
                      aria-pressed={i === sel}
                      onClick={() => setSelected(i)}
                    >
                      <span className="pin-creator__swatch" style={{ background: PALETTE_V1[s.color] }} aria-hidden="true" />
                      <span>
                        Layer {i + 1}
                        {layerTag(i, count)}: {label(s.shape)}, {SIZE_NAMES[s.size]}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="pin-creator__icon-button"
                      aria-label={`Remove layer ${i + 1}`}
                      disabled={!canRemoveLayer(draft)}
                      onClick={() => onRemove(i)}
                    >
                      ✕
                    </button>
                  </li>
                )
              })}
            </ol>
            <div className="pin-creator__row">
              <button type="button" className="pin-creator__button" disabled={!canAddLayer(draft)} onClick={onAdd}>
                Add layer
              </button>
              <button type="button" className="pin-creator__button" onClick={onReset}>
                Reset to default
              </button>
            </div>
            {!canAddLayer(draft) && <p className="pin-creator__hint">A pin can have at most 3 layers.</p>}
          </section>

          <section className="pin-creator__column pin-creator__column--settings" aria-label={`Settings for layer ${sel + 1}`}>
            <h3 className="pin-creator__heading">Layer {sel + 1} settings</h3>

            <AccordionGroup id="shape" title="Shape" summary={label(layer.shape)} open={openGroup === 'shape'} onToggle={toggleGroup}>
              <div className="pin-creator__choices">
                {SHAPE_KINDS.map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    className="pin-creator__choice"
                    aria-pressed={layer.shape === kind}
                    onClick={() => edit(updateLayer(draft, sel, { shape: kind }))}
                  >
                    {label(kind)}
                  </button>
                ))}
              </div>
            </AccordionGroup>

            <AccordionGroup
              id="colour"
              title="Colour"
              summary={
                <>
                  <span className="pin-creator__swatch pin-creator__swatch--small" style={{ background: PALETTE_V1[layer.color] }} aria-hidden="true" />
                  {PALETTE_V1[layer.color]}
                </>
              }
              open={openGroup === 'colour'}
              onToggle={toggleGroup}
            >
              <div className="pin-creator__palette">
                {PALETTE_V1.map((hex, index) => (
                  <button
                    key={index}
                    type="button"
                    className="pin-creator__color"
                    style={{ background: hex }}
                    aria-label={`Colour ${index}, ${hex}`}
                    aria-pressed={layer.color === index}
                    onClick={() => edit(updateLayer(draft, sel, { color: index }))}
                  />
                ))}
              </div>
            </AccordionGroup>

            <AccordionGroup id="size" title="Size" summary={layer.size} open={openGroup === 'size'} onToggle={toggleGroup}>
              <div className="pin-creator__choices">
                {SHAPE_SIZES.map((size) => (
                  <button
                    key={size}
                    type="button"
                    className="pin-creator__choice"
                    aria-pressed={layer.size === size}
                    aria-label={`Size ${SIZE_NAMES[size]}`}
                    onClick={() => edit(updateLayer(draft, sel, { size }))}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </AccordionGroup>

            <AccordionGroup id="rotx" title="Rotation X" summary={`${layer.rotX}°`} open={openGroup === 'rotx'} onToggle={toggleGroup}>
              <RotationControl axis="X" value={layer.rotX} onChange={(rotX) => edit(updateLayer(draft, sel, { rotX }))} />
            </AccordionGroup>

            <AccordionGroup id="roty" title="Rotation Y" summary={`${layer.rotY}°`} open={openGroup === 'roty'} onToggle={toggleGroup}>
              <RotationControl axis="Y" value={layer.rotY} onChange={(rotY) => edit(updateLayer(draft, sel, { rotY }))} />
            </AccordionGroup>

            <AccordionGroup id="gap" title="Gap above" summary={GAP_SUMMARY[layer.gapAbove]} open={openGroup === 'gap'} onToggle={toggleGroup}>
              <div className="pin-creator__choices">
                {GAP_VALUES.map((gap) => (
                  <button
                    key={gap}
                    type="button"
                    className="pin-creator__choice"
                    aria-pressed={layer.gapAbove === gap}
                    aria-label={`Gap above ${GAP_NAMES[gap]}`}
                    onClick={() => edit(updateLayer(draft, sel, { gapAbove: gap }))}
                  >
                    {GAP_NAMES[gap]}
                  </button>
                ))}
              </div>
              {sel === count - 1 && <p className="pin-creator__hint">The top layer has nothing above it, so its gap has no effect.</p>}
            </AccordionGroup>
          </section>
          </div>
        </div>

        {!landscape && (
          <footer className="pin-creator__footer">
            {loadFailedEl}
            {messageEl}
            <button
              type="button"
              className="pin-creator__button pin-creator__button--primary"
              disabled={saveDisabled}
              onClick={onSave}
            >
              {saveLabel}
            </button>
          </footer>
        )}

        {confirming && (
          <div className="pin-creator__confirm" role="alertdialog" aria-modal="true" aria-labelledby={`${titleId}-confirm`}>
            <h3 id={`${titleId}-confirm`} className="pin-creator__heading">
              Discard changes?
            </h3>
            <p>Your unsaved changes will be lost. Your saved pin design stays as it is.</p>
            <div className="pin-creator__row">
              <button type="button" className="pin-creator__button" onClick={closeEditor}>
                Discard
              </button>
              <button
                type="button"
                className="pin-creator__button pin-creator__button--primary"
                autoFocus
                onClick={() => setConfirming(false)}
              >
                Keep editing
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

interface RotationControlProps {
  axis: 'X' | 'Y'
  value: number
  onChange: (value: number) => void
}

/** Rotation in 15 degree steps, 0 to 345. Only X and Y exist. */
function RotationControl({ axis, value, onChange }: RotationControlProps) {
  const id = useId()
  return (
    <div className="pin-creator__rotation">
      <label htmlFor={id}>Rotation {axis}</label>
      <div className="pin-creator__row">
        <button
          type="button"
          className="pin-creator__icon-button"
          aria-label={`Rotation ${axis} minus ${ROTATION_STEP} degrees`}
          onClick={() => onChange(stepRotation(value, -1))}
        >
          −
        </button>
        <input
          id={id}
          type="range"
          min={0}
          max={MAX_ROTATION}
          step={ROTATION_STEP}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <button
          type="button"
          className="pin-creator__icon-button"
          aria-label={`Rotation ${axis} plus ${ROTATION_STEP} degrees`}
          onClick={() => onChange(stepRotation(value, 1))}
        >
          +
        </button>
        <output htmlFor={id} className="pin-creator__degrees">
          {value}°
        </output>
      </div>
    </div>
  )
}

interface AccordionGroupProps {
  id: GroupId
  title: string
  summary: ReactNode
  open: boolean
  onToggle: (id: GroupId) => void
  children: ReactNode
}

/** One collapsible settings group. The parent keeps which group is open, so only one is open at a time. */
function AccordionGroup({ id, title, summary, open, onToggle, children }: AccordionGroupProps) {
  const base = useId()
  const headerId = `${base}-header`
  const regionId = `${base}-region`
  return (
    <div className="pin-creator__accordion" data-open={open}>
      <button
        type="button"
        id={headerId}
        className="pin-creator__accordion-header"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => onToggle(id)}
      >
        <span className="pin-creator__accordion-title">{title}</span>{' '}
        <span className="pin-creator__accordion-summary">{summary}</span>{' '}
        <span className="pin-creator__chevron" aria-hidden="true">
          ▾
        </span>
      </button>
      <div id={regionId} role="region" aria-labelledby={headerId} hidden={!open} className="pin-creator__accordion-region">
        {children}
      </div>
    </div>
  )
}