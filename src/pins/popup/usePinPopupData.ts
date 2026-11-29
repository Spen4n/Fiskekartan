/**
 * Logic layer of the pin popup (D-48): loads the pin, its owner info and design, species, images
 * and (owner only) the private note; derives permissions; exposes the actions. Presentation
 * components receive only the plain values returned here and never call a backend.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useOwnDesign } from '../../pin-creator/OwnDesignContext'
import { FLOTET_V1 } from '../../pin-design/defaults'
import type { PinDesign } from '../../pin-design/types'
import { validatePinDesign } from '../../pin-design/validatePinDesign'
import { useSpeciesBackend } from '../../species/SpeciesContext'
import { useSpeciesNavigation } from '../../species/useSpeciesNavigation'
import type { BackendError, OwnPin, PinDetails, PinOwnerInfo, Species } from '../../supabase/backend'
import { describePinError } from '../api'
import { IMAGE_REFRESH_MS, usePinImagesBackend } from '../gallery/PinImagesContext'
import { useOwnPins } from '../OwnPinsContext'
import { usePinPopupBackend, type KnownPinFields } from './PinPopupContext'

/** At most seven images per pin (Requirement 31.4). */
export const MAX_POPUP_IMAGES = 7
export { IMAGE_REFRESH_MS } from '../gallery/PinImagesContext'

export const LOAD_ERROR_MESSAGE = "This fishing spot couldn't be loaded. Check your connection and try again."
export const MISSING_MESSAGE = 'This fishing spot is not available.'
export const NOT_OWNER_MESSAGE = 'Only the owner can delete this fishing spot.'

export interface PopupImage {
  imageId: string
  url: string
}

export type PinPopupStatus = 'loading' | 'ready' | 'missing' | 'error'

export interface PinPopupData {
  status: PinPopupStatus
  /** Message for `error` / `missing`. */
  message: string | null
  name: string
  description: string | null
  permitRequired: 'yes' | 'no' | 'unknown'
  permitInfo: string | null
  visibility: 'private' | 'public'
  pinType: 'normal' | 'favorite'
  /** Plain text. Null when there is no username (own favourite copy). */
  creatorName: string | null
  /** Stable owner id from `get_pin_owner_info`; null while unknown or for own favourite copies. */
  creatorId: string | null
  /** Coordinates for "View on Map", or null while unknown. */
  location: { latitude: number; longitude: number } | null
  design: PinDesign
  species: Species[]
  images: PopupImage[]
  /** The private note text; only ever filled for the owner. */
  note: string | null
  /** The caller's own row for this pin (used by the visibility control). */
  ownPin: OwnPin | undefined

  isOwner: boolean
  canSeeNotes: boolean
  canDelete: boolean
  canToggleVisibility: boolean
  /** Public Normal_Pin whose `favorite_count` came with `get_pin_owner_info` (0 included). */
  showFavouriteCount: boolean
  favouriteCount: number | null

  speciesId: number | null
  openSpecies(speciesId: number): void
  back(): void
  /** The gallery window is open (grid of all images, or one enlarged image). */
  galleryOpen: boolean
  /** Index of the enlarged image, or null while the grid is shown. */
  galleryIndex: number | null
  /** `null` opens the grid of all images; a number opens that image enlarged. */
  openGallery(index: number | null): void
  /** From the enlarged image back to the grid. */
  showGalleryGrid(): void
  closeGallery(): void
  confirmingDelete: boolean
  askDelete(): void
  cancelDelete(): void
  deleting: boolean
  deleteError: string | null
  /** Calls delete_own_pin, reloads the own pins and closes the popup. */
  deletePin(): Promise<void>

  /**
   * The edit pencil may be shown: owner, pin loaded, and the private note and the species list were
   * read (saving over data that failed to load could overwrite it).
   */
  updatedAt: string | null
  canEdit: boolean
  editing: boolean
  openEdit(): void
  closeEdit(): void
  /** Species ids of the pin in order (for the edit form). */
  speciesIds: number[]
  /** Re-reads pin fields, species and note, and the caller's own pins (after the edit form saved). */
  refreshDetails(): void
  reloadAfterEdit(): void
}

interface Loaded {
  details?: PinDetails | null
  info?: PinOwnerInfo | null
  failed?: boolean
  species?: Species[]
  images?: PopupImage[]
  note?: string | null
}

function describeDeleteError(error: BackendError | null): string {
  const text = `${error?.code ?? ''} ${error?.message ?? ''}`.toLowerCase()
  if (text.includes('not_owner')) return NOT_OWNER_MESSAGE
  return describePinError(error)
}

export function usePinPopupData(pinId: string, known: KnownPinFields | undefined, onClose: () => void): PinPopupData {
  const backend = usePinPopupBackend()
  const speciesBackend = useSpeciesBackend()
  const imagesBackend = usePinImagesBackend()
  const { pins: ownPins, reload } = useOwnPins(false)
  const { design: ownDesign } = useOwnDesign()
  const [loaded, setLoaded] = useState<Loaded>({})
  const [imageRound, setImageRound] = useState(0)
  const [dataRound, setDataRound] = useState(0)
  const [editing, setEditing] = useState(false)
  const nav = useSpeciesNavigation()
  const [gallery, setGallery] = useState<{ open: boolean; index: number | null }>({ open: false, index: null })
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const deletingRef = useRef(false)
  const aliveRef = useRef(true)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])
  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  const ownPin = ownPins.find((p) => p.id === pinId)
  const isOwner = Boolean(ownPin) || loaded.info?.isOwn === true

  // Pin fields, owner info and species. Responses that arrive after the popup changed are dropped.
  useEffect(() => {
    let current = true
    const patch = (part: Loaded) => {
      if (current) setLoaded((previous) => ({ ...previous, ...part }))
    }
    if (!backend) {
      patch({ failed: true })
      return
    }
    backend.getPinDetails(pinId).then(
      (r) => (r.error ? patch({ failed: true }) : patch({ details: r.pin })),
      () => patch({ failed: true }),
    )
    backend.getPinOwnerInfo(pinId).then(
      (r) => {
        if (!r.error) patch({ info: r.info })
      },
      () => {},
    )
    if (speciesBackend) {
      speciesBackend.listPinSpecies(pinId).then(
        (r) => {
          if (!r.error && r.species) patch({ species: r.species })
        },
        () => {},
      )
    }
    return () => {
      current = false
    }
  }, [backend, speciesBackend, pinId, dataRound])

  // Images: active slots only, ONE batch of signed URLs (600 s). Refreshed before they expire.
  useEffect(() => {
    if (!imagesBackend) return
    let current = true
    let timer: ReturnType<typeof setTimeout> | undefined
    ;(async () => {
      const listed = await imagesBackend.listPinImages(pinId)
      if (!current || listed.error || !listed.slots) return
      const active = listed.slots.filter((s) => s.state === 'active').map((s) => s.imageId)
      let urls: Record<string, string> = {}
      if (active.length > 0) {
        const signed = await imagesBackend.getImageUrls(active)
        if (!current) return
        if (!signed.error && signed.urls) urls = signed.urls
      }
      const images = active.filter((id) => urls[id]).slice(0, MAX_POPUP_IMAGES).map((id) => ({ imageId: id, url: urls[id] }))
      setLoaded((previous) => ({ ...previous, images }))
      timer = setTimeout(() => {
        if (current) setImageRound((n) => n + 1)
      }, IMAGE_REFRESH_MS)
    })().catch(() => {})
    return () => {
      current = false
      if (timer) clearTimeout(timer)
    }
  }, [imagesBackend, pinId, imageRound])

  // The private note is read for the owner only; nobody else's request is even made.
  useEffect(() => {
    if (!backend || !isOwner) return
    let current = true
    backend.getPrivateNote(pinId).then(
      (r) => {
        if (current && !r.error) setLoaded((previous) => ({ ...previous, note: r.note }))
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [backend, isOwner, pinId, dataRound])

  const details = loaded.details ?? undefined
  const pinType = ownPin?.pinType ?? details?.pinType ?? known?.pinType ?? 'normal'
  const visibility = details?.visibility ?? ownPin?.visibility ?? known?.visibility ?? 'private'

  let status: PinPopupStatus = 'ready'
  let message: string | null = null
  if (loaded.failed && !details) {
    status = 'error'
    message = LOAD_ERROR_MESSAGE
  } else if (loaded.details === null) {
    status = 'missing'
    message = MISSING_MESSAGE
  } else if (!details && (dataRound > 0 || (!known && !ownPin))) {
    status = 'loading'
  }

  // Own normal pins show the current personal design; a favourite copy shows its stored snapshot.
  let design: PinDesign = FLOTET_V1
  if (pinType === 'normal' && isOwner) design = ownDesign
  else if (loaded.info) {
    const checked = validatePinDesign(loaded.info.design)
    if (checked.ok) design = checked.value
  }

  // Coordinates the caller can already read (own pin row, or the granted columns of a readable pin).
  const lat = ownPin?.latitude ?? details?.latitude
  const lng = ownPin?.longitude ?? details?.longitude
  const location = typeof lat === 'number' && typeof lng === 'number' ? { latitude: lat, longitude: lng } : null
  // Public Normal_Pins only; 0 is shown. Never for private pins or Favorite_Copies.
  const favouriteCount = visibility === 'public' && pinType === 'normal' ? (loaded.info?.favoriteCount ?? null) : null

  const canDelete = isOwner
  const canToggleVisibility = isOwner && pinType === 'normal' && Boolean(ownPin)
  const noteReady = loaded.note !== undefined
  const speciesReady = loaded.species !== undefined || !speciesBackend
  const canEdit = isOwner && Boolean(backend) && Boolean(details) && noteReady && speciesReady
  const openEdit = useCallback(() => setEditing(true), [])
  const closeEdit = useCallback(() => setEditing(false), [])
  const refreshDetails = useCallback(() => {
    // Recheck public availability and the server count after a write. A failed
    // follow-up read must not leave the previous count on screen.
    setLoaded(old => old.info ? { ...old, info: { ...old.info, favoriteCount: null } } : old)
    setDataRound(n => n + 1)
  }, [])
  const reloadAfterEdit = useCallback(() => {
    setLoaded({})
    setImageRound((n) => n + 1)
    setDataRound((n) => n + 1)
    reload()
  }, [reload])

  const openGallery = useCallback((index: number | null) => setGallery({ open: true, index }), [])
  const showGalleryGrid = useCallback(() => setGallery({ open: true, index: null }), [])
  const closeGallery = useCallback(() => setGallery({ open: false, index: null }), [])
  const askDelete = useCallback(() => {
    setDeleteError(null)
    setConfirmingDelete(true)
  }, [])
  const cancelDelete = useCallback(() => {
    if (!deletingRef.current) setConfirmingDelete(false)
  }, [])

  const deletePin = useCallback(async () => {
    if (!backend || !canDelete || deletingRef.current) return
    deletingRef.current = true
    setDeleting(true)
    setDeleteError(null)
    let failure: string | null = null
    try {
      const result = await backend.deletePin(pinId)
      if (result.error) failure = describeDeleteError(result.error)
    } catch {
      failure = describeDeleteError(null)
    }
    deletingRef.current = false
    if (!failure) {
      reload()
      onCloseRef.current()
      return
    }
    if (!aliveRef.current) return
    setDeleting(false)
    setDeleteError(failure)
  }, [backend, canDelete, pinId, reload])

  return {
    status,
    message,
    name: details?.name ?? ownPin?.name ?? known?.name ?? '',
    description: details?.description ?? null,
    permitRequired: details?.permitRequired ?? ownPin?.permitRequired ?? known?.permitRequired ?? 'unknown',
    permitInfo: details?.permitInfo ?? null,
    visibility,
    pinType,
    creatorName: loaded.info?.ownerUsername ?? null,
    creatorId: loaded.info?.ownerId ?? null,
    location,
    design,
    species: loaded.species ?? [],
    images: loaded.images ?? [],
    note: isOwner ? (loaded.note ?? null) : null,
    ownPin,
    isOwner,
    canSeeNotes: isOwner,
    canDelete,
    canToggleVisibility,
    showFavouriteCount: favouriteCount !== null,
    favouriteCount,
    speciesId: nav.view.kind === 'detail' ? nav.view.speciesId : null,
    openSpecies: nav.openSpecies,
    back: nav.back,
    galleryOpen: gallery.open,
    galleryIndex: gallery.index,
    openGallery,
    showGalleryGrid,
    closeGallery,
    confirmingDelete,
    askDelete,
    cancelDelete,
    deleting,
    deleteError,
    deletePin,
    updatedAt: details?.updatedAt ?? null,
    canEdit,
    editing,
    openEdit,
    closeEdit,
    speciesIds: (loaded.species ?? []).map((s) => s.id),
    refreshDetails,
    reloadAfterEdit,
  }
}
